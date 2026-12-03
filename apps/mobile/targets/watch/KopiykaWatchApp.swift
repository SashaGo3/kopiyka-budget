import SwiftUI
import AppIntents
import UserNotifications
import WatchKit

@main
struct KopiykaWatchApp: App {
  @WKApplicationDelegateAdaptor private var delegate: WatchAppDelegate
  @StateObject private var session = WatchSession.shared
  @StateObject private var nav = WatchNav.shared
  @StateObject private var draft = WatchDraft.shared
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      ContentView()
        .environmentObject(session)
        .environmentObject(nav)
        .environmentObject(draft)
        .onAppear { session.activate(); WatchShot.open() }
        .onChange(of: phase) { _, p in if p == .active { session.refresh() } }
        // Complications (`widgetURL`) and `kopiyka://…` links land here: straight to a blank amount.
        .onOpenURL { _ in nav.resetToQuickAdd() }
    }
  }
}

/// The phone's payment notifications reach the wrist (iOS mirrors them while the phone is locked).
/// Tapping one opens the watch app on that payment's check screen, or on Pending when it lists
/// several (KPNotify.payment puts `transaction_id` / `transaction_ids` in it).
final class WatchAppDelegate: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {
  func applicationDidFinishLaunching() { UNUserNotificationCenter.current().delegate = self }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    let info = response.notification.request.content.userInfo
    let ids = info["transaction_ids"] as? [String] ?? []
    let id = info["transaction_id"] as? String
    let reminder = info["kind"] as? String == "pending_evening"
    await MainActor.run { WatchNav.shared.openFromNotification(id: ids.count > 1 || reminder ? nil : id) }
  }

  /// With the watch app open, the banner still shows.
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
    [.banner, .list]
  }
}

/// Navigation state shared by the pages, the Action-button intent and complication taps.
/// Kept small on purpose: every view observing it re-renders when anything here changes.
@MainActor
final class WatchNav: ObservableObject {
  static let shared = WatchNav()
  /// Horizontal page: 0 = keypad (default), 4 = Pending (only while something waits), 1 = History, 2 = Budgets, 3 = Status.
  @Published var page = 0
  @Published var path = NavigationPath()
  /// Pending entries put off with "Later" while checking: the next one is one not put off yet.
  var later: Set<String> = []
  /// A payment a notification was tapped for that the watch has not heard about yet: opened when
  /// the phone's next state brings it (`WatchSession.apply`).
  var awaited: String?

  /// From a tapped notification: that payment's check screen when it waits, else Pending (or History).
  func openFromNotification(id: String?) {
    let session = WatchSession.shared
    later = []
    if let id, session.pending.contains(where: { $0.id == id }) {
      page = 4
      path = NavigationPath([QuickStep.check(id)])
      return
    }
    path = NavigationPath()
    page = session.pending.isEmpty ? 1 : 4
    awaited = id
    session.refresh(force: true)
  }

  /// Called after each new state: opens the payment a notification was tapped for, once it is here.
  func stateArrived() {
    guard let id = awaited, WatchSession.shared.pending.contains(where: { $0.id == id }) else { return }
    awaited = nil
    page = 4
    path = NavigationPath([QuickStep.check(id)])
  }

  /// Checking pending entries one after another: the next after `id`, or back to the list when none is left.
  func checkNext(after id: String?) {
    if let id { later.insert(id) }
    let waiting = WatchSession.shared.pending.map(\.id)
    if let next = waiting.first(where: { !later.contains($0) && $0 != id }) {
      path = NavigationPath([QuickStep.check(next)])
    } else {
      later = []
      path = NavigationPath()
    }
  }
  /// Back to a blank amount on the keypad (Action button / Siri / complication).
  func resetToQuickAdd() {
    if !path.isEmpty { path = NavigationPath() }
    if page != 0 { page = 0 }
    WatchDraft.shared.text = ""
    WatchDraft.shared.note = ""
    WatchDraft.shared.income = false
    WatchDraft.shared.accountId = nil
    WatchDraft.shared.onWhole = false
  }
}

/// The amount being typed. Its own object so a keystroke re-renders only the keypad,
/// not the navigation stack, the pager and every list in it.
@MainActor
final class WatchDraft: ObservableObject {
  static let shared = WatchDraft()
  @Published var text = ""          // typed amount, e.g. "12.5"
  @Published var note = ""          // dictated or scribbled on the category list; empty for most entries
  /// Money coming in (the + beside the amount): the categories offered are income ones and the amount is saved positive.
  @Published var income = false
  /// The phone keypad's dot toggle: with a dot typed, a second tap on "." goes back to the whole part,
  /// and digits go in before the dot until it is tapped again (`Keypad.tsx`, `onWhole`).
  @Published var onWhole = false
  /// The account picked on the chip beside the clock; nil is the phone's current account. Back to nil after a save.
  @Published var accountId: String? = nil
  var value: Double { Double(text) ?? 0 }
  /// The account this entry goes to.
  var account: KPWatchState.Account? {
    let s = WatchSession.shared.state
    return accountId.flatMap { id in s.accounts.first { $0.id == id } } ?? s.defaultAccount
  }
}

/// Screenshots (scripts/screenshots/capture.sh): launched with `-KPShot <screen>` and `-KPShotAmount
/// <amount>`, the app opens on that screen with the amount typed, so a capture needs no taps. Launch
/// arguments are not something a person can pass on a watch; without them nothing here runs.
enum WatchShot {
  @MainActor static func open() {
    let args = UserDefaults.standard
    guard let shot = args.string(forKey: "KPShot") else { return }
    let nav = WatchNav.shared
    WatchDraft.shared.text = args.string(forKey: "KPShotAmount") ?? ""
    switch shot {
    case "categories": nav.path = NavigationPath([QuickStep.category])
    case "tags":
      // The tags of the category the list puts first, as the logging flow would reach them.
      let s = WatchSession.shared.state
      var path = NavigationPath()
      path.append(QuickStep.category)
      path.append(QuickStep.tags(KPRank.categories(s.categories, kind: "expense").first?.id))
      nav.path = path
    case "history": nav.page = 1
    case "budgets": nav.page = 2
    case "status": nav.page = 3
    case "pending": nav.page = 4
    case "check":
      nav.page = 4
      if let first = WatchSession.shared.pending.first { nav.path = NavigationPath([QuickStep.check(first.id)]) }
    case "income": WatchDraft.shared.income = true
    // What tapping a payment notification does (`WatchAppDelegate`), for a payment by id: the
    // simulator will not deliver a mirrored notification to test it the real way.
    case "notification": nav.openFromNotification(id: args.string(forKey: "KPShotTx"))
    default: break   // "keypad"
    }
  }
}

/// Bind this to the Ultra's Action button (Settings → Action Button → Shortcut) or run it from Siri on the watch.
struct WatchQuickAddIntent: AppIntent {
  static var title: LocalizedStringResource = "native.watch.intent.title"
  static var description = IntentDescription("native.watch.intent.description")
  static var openAppWhenRun = true
  @MainActor
  func perform() async throws -> some IntentResult {
    WatchNav.shared.resetToQuickAdd()
    return .result()
  }
}

struct WatchShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: WatchQuickAddIntent(), phrases: ["Log expense in \(.applicationName)", "Add expense in \(.applicationName)"], shortTitle: "native.watch.intent.title", systemImageName: "plus.circle")
  }
}
