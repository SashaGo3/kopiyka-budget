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
        .onOpenURL { _ in nav.resetToQuickAdd() }
    }
  }
}

final class WatchAppDelegate: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {
  func applicationDidFinishLaunching() { UNUserNotificationCenter.current().delegate = self }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    let info = response.notification.request.content.userInfo
    let ids = info["transaction_ids"] as? [String] ?? []
    let id = info["transaction_id"] as? String
    let reminder = info["kind"] as? String == "pending_evening"
    await MainActor.run { WatchNav.shared.openFromNotification(id: ids.count > 1 || reminder ? nil : id) }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
    [.banner, .list]
  }
}

@MainActor
final class WatchNav: ObservableObject {
  static let shared = WatchNav()
  @Published var page = 0
  @Published var path = NavigationPath()
  var later: Set<String> = []
  var awaited: String?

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

  func stateArrived() {
    guard let id = awaited, WatchSession.shared.pending.contains(where: { $0.id == id }) else { return }
    awaited = nil
    page = 4
    path = NavigationPath([QuickStep.check(id)])
  }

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

@MainActor
final class WatchDraft: ObservableObject {
  static let shared = WatchDraft()
  @Published var text = ""
  @Published var note = ""
  @Published var income = false
  @Published var onWhole = false
  @Published var accountId: String? = nil
  var value: Double { Double(text) ?? 0 }
  var account: KPWatchState.Account? {
    let s = WatchSession.shared.state
    return accountId.flatMap { id in s.accounts.first { $0.id == id } } ?? s.defaultAccount
  }
}

enum WatchShot {
  @MainActor static func open() {
    let args = UserDefaults.standard
    guard let shot = args.string(forKey: "KPShot") else { return }
    let nav = WatchNav.shared
    WatchDraft.shared.text = args.string(forKey: "KPShotAmount") ?? ""
    switch shot {
    case "categories": nav.path = NavigationPath([QuickStep.category])
    case "tags":
      let s = WatchSession.shared.state
      var path = NavigationPath()
      path.append(QuickStep.category)
      path.append(QuickStep.tags(KPRank.categories(s.categories, kind: "expense").first?.id))
      nav.path = path
    case "history": nav.page = 1
    case "entry":
      nav.page = 1
      if let first = WatchSession.shared.historyDays.first?.rows.first { nav.path = NavigationPath([QuickStep.entry(first.id)]) }
    case "budgets": nav.page = 2
    case "status": nav.page = 3
    case "pending": nav.page = 4
    case "check":
      nav.page = 4
      if let first = WatchSession.shared.pending.first { nav.path = NavigationPath([QuickStep.check(first.id)]) }
    case "income": WatchDraft.shared.income = true
    case "notification": nav.openFromNotification(id: args.string(forKey: "KPShotTx"))
    default: break
    }
  }
}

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
