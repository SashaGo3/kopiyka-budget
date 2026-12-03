import Combine
import MapKit
import SwiftUI
import WatchKit

/// Four horizontal pages inside one NavigationStack (the stack must wrap the TabView on
/// watchOS 10+; pushes for the entry flow land on that outer stack). The path is a type-erased
/// NavigationPath on purpose: a typed `[QuickStep]` binding hits SwiftUI's
/// `AnyNavigationPath.Error.comparisonTypeMismatch` fatal when pages change mid-pop.
///
/// Keypad (default) | History | Budgets | Status. Amount → category → tags → saved, then the
/// app moves to History; swiping back (or the Action button / complication) returns to the keypad.
/// The account is always the app's current account (meta `current_account`).
///
/// Performance notes (Ultra 1): this view observes only `WatchNav` (page + path). The session
/// is read through `WatchSession.shared` inside closures so keystrokes, reachability flips and
/// location fixes never re-render the stack; list rows are precomputed plain values.
struct ContentView: View {
  @EnvironmentObject var nav: WatchNav
  /// Whether anything waits in Pending: the page is there only then, right after the keypad.
  @State private var hasPending = !WatchSession.shared.pending.isEmpty

  var body: some View {
    // Measured outside the NavigationStack on purpose. A page inside the pager is told its top
    // safe-area inset is 66pt (room reserved for the navigation bar) for as long as the swipe
    // animates and 47.5pt (bar hidden) once it settles, so anything that sizes or places itself
    // from its own geometry snaps by that difference on the frame the transition ends — which is
    // the keypad jump. Out here the numbers never move, so `room` is the same before, during and
    // after a swipe.
    GeometryReader { screen in
      // Height the keypad may fill: everything below the clock, minus its own bottom clearance.
      let room = screen.size.height + screen.safeAreaInsets.bottom - LogPage.bottomInset
      // How big this watch is next to the Ultra (211 pt wide) the keypad was drawn for: every size on it scales by this.
      let scale = min(1.05, max(0.7, screen.size.width / 211))
      NavigationStack(path: $nav.path) {
        TabView(selection: $nav.page) {
          LogPage(room: room, k: scale).tag(0)
          if hasPending { PendingPage().tag(4) }
          HistoryPage().tag(1)
          BudgetsPage().tag(2)
          StatusPage().tag(3)
        }
        // No page dots: the keypad's bottom row sits right above them, and four unlabelled dots
        // say less than the swipe itself does.
        .tabViewStyle(.page(indexDisplayMode: .never))
        // One navigation-bar state for all four pages, so no page is the odd one out mid-swipe.
        // The bar's height still comes back into the page's safe area while the pager animates,
        // which is why the keypad reads its size from outside the stack rather than from itself.
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(for: QuickStep.self) { step in
          let session = WatchSession.shared
          switch step {
          case .category:
            CategoryPickView(noteRow: true, kind: WatchDraft.shared.income ? "income" : "expense") { cat in
              // Skip the tags step when nothing could be picked anyway.
              let ranked = KPRank.tags(session.state.tags, category: cat, categories: session.state.categories, together: session.state.together)
              if ranked.isEmpty { save(category: cat, tags: []) } else { nav.path.append(QuickStep.tags(cat?.id)) }
            }
          case .tags(let catId):
            TagsPickView(category: session.state.category(catId), amountLabel: amountLabel) { tags in save(category: session.state.category(catId), tags: tags) }
          case .entry(let id):
            EntryView(id: id)
          case .approveCategory(let id):
            // Choosing the category is the approval; while checking, on to the next pending entry.
            CategoryPickView(noteRow: false, kind: (session.pending.first { $0.id == id }?.item.income ?? false) ? "income" : "expense") { cat in
              session.approve(id, category: cat)
              WKInterfaceDevice.current().play(.success)
              if nav.page == 4 { nav.checkNext(after: id) } else { nav.path = NavigationPath() }
            }
          case .account:
            AccountPickView()
          case .check(let id):
            // A fresh view per entry, so the next one opens at its top, amount first, not where the last was scrolled.
            CheckView(id: id).id(id)
          }
        }
      }
      .onReceive(WatchSession.shared.$pending.map { !$0.isEmpty }.removeDuplicates()) { any in
        if any != hasPending { hasPending = any }
        // The page goes when the last one is checked: land on History rather than nowhere.
        if !any && nav.page == 4 { nav.page = 1 }
      }
    }
  }

  var amountLabel: String {
    let s = WatchSession.shared
    return KPFormat.money(WatchDraft.shared.value, WatchDraft.shared.account?.currency ?? s.state.defaultAccount?.currency ?? "")
  }

  func save(category: KPWatchState.Category?, tags: [String]) {
    let session = WatchSession.shared, draft = WatchDraft.shared
    guard let acc = draft.account, draft.value > 0 else { return }
    let minor = KPFormat.minor(draft.value, acc.currency)
    _ = session.add(amountMinor: draft.income ? minor : -minor, account: acc, category: category, tagIds: tags, note: draft.note.trimmingCharacters(in: .whitespacesAndNewlines))
    WKInterfaceDevice.current().play(.success)
    nav.path = NavigationPath()
    draft.text = ""
    draft.note = ""
    draft.income = false
    draft.accountId = nil
    nav.page = 1
  }
}

// MARK: - Log page (amount keypad)

/// What the outer stack can push: the logging flow, and an entry tapped in History.
enum QuickStep: Hashable { case category, tags(String?), entry(String), approveCategory(String), check(String), account }

/// Big amount row that doubles as "Next", 3×4 keypad filling the rest of the screen.
/// No ScrollView and no lazy grid (twelve fixed keys), so it always sits below the clock and
/// nothing can scroll under the status bar. Every key is a `ConcentricRectangle`: in the middle
/// it is an ordinary rounded key, and at the bottom corners it follows the screen's own curve, so
/// "." and "⌫" are never cut by it on any size of watch.
///
/// It takes `room` from `ContentView` rather than measuring itself, and hangs off the bottom
/// edge: inside the pager a page's top safe-area inset changes while the swipe animates, so a
/// self-measured, top-aligned keypad resized and slid up the moment the transition finished.
/// The bottom edge stays put through all of that, and `room` never changes at all.
struct LogPage: View {
  let room: CGFloat
  @EnvironmentObject var draft: WatchDraft
  @EnvironmentObject var nav: WatchNav

  /// The two things the keypad shows from the session, copied in when the phone pushes new state.
  /// Observing `WatchSession` itself re-rendered the whole keypad on every reachability flip,
  /// location fix, history rebuild and state push — also in the middle of the page transition,
  /// which is what made the swipe from History to the keypad stutter.
  /// The phone's current account, copied in when the phone pushes new state.
  @State private var phoneAccount: KPWatchState.Account? = WatchSession.shared.state.defaultAccount
  @State private var accountCount = WatchSession.shared.state.accounts.count
  /// The account the entry goes to: the one picked on the chip, else the phone's.
  private var account: KPWatchState.Account? {
    draft.accountId.flatMap { id in WatchSession.shared.state.accounts.first { $0.id == id } } ?? phoneAccount
  }
  @State private var hasData = WatchSession.shared.hasData
  @State private var palette: KPWatchState.Palette = WatchSession.shared.state.palette ?? .standard

  /// Small watches (40/41/42 mm) have about 150 pt under the clock: everything tightens there so the
  /// keys keep a size a finger can hit (2026-12-03, the 40 mm overflowed under the clock).
  /// The watch's size next to the Ultra's (1). The keypad is the Ultra's, scaled by it as a whole, so
  /// a 40 mm watch shows the same layout smaller rather than a squeezed one (2026-12-03).
  let k: CGFloat
  private var amountHeight: CGFloat { 44 * k }
  /// Between keys: wide enough that each key's extrusion still has black around it (2026-12-03).
  private var gap: CGFloat { 6 * k }
  /// Between the amount row and the keys: they are two things, not one grid.
  private var amountGap: CGFloat { 8 * k }

  /// Clearance above the curved bottom edge. More than the curve alone needs: a key can round its
  /// corner only to half its height, so the bottom row sits high enough that this still follows the
  /// screen's on the roundest watch (the Ultra).
  static let bottomInset: CGFloat = 16
  /// Space either side of the keypad.
  static let sideInset: CGFloat = 9
  var shown: String { draft.text.isEmpty ? "0" : draft.text }
  var hasAmount: Bool { draft.value > 0 }

  var body: some View {
    let keyHeight = max(20, min(48 * k, (room - amountHeight - amountGap - gap * 3) / 4))
    let ready = hasAmount && account != nil
    // Nothing to log into before the phone has sent its accounts: say so, instead of a keypad that cannot save.
    if !hasData {
      VStack(spacing: 8) {
        Image(systemName: "iphone.and.arrow.forward").font(.title2).foregroundStyle(Tone.tint)
        Text(L10n.Watch.syncOnce).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
      }
      .padding(.horizontal, 12)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .onReceive(WatchSession.shared.$state) { s in if !s.accounts.isEmpty { hasData = true } }
    } else {
    VStack(spacing: amountGap) {
      HStack(spacing: gap) {
        // Expense or income: the sign in front of the amount, as on the phone's entry sheet.
        Button {
          WKInterfaceDevice.current().play(.click)
          draft.income.toggle()
        } label: {
          Image(systemName: draft.income ? "plus" : "minus")
            .font(.system(size: 20 * k, weight: .bold, design: .rounded))
            .foregroundStyle(draft.income ? Tone.green : Tone.red)
            .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(RaisedStyle(face: Tone.card, under: Tone.edge, shape: RoundedRectangle(cornerRadius: 12 * k, style: .continuous), depth: CGSize(width: 2 * k, height: 3 * k)))
        .frame(width: 38 * k, height: amountHeight)
        .accessibilityLabel(draft.income ? L10n.Watch.income : L10n.Watch.expense)
        .accessibilityHint(L10n.Watch.kindHint)

        Button { nav.path = NavigationPath([QuickStep.category]) } label: {
          HStack(alignment: .firstTextBaseline, spacing: 4) {
            // The amount gives way last: it shrinks to fit, and the currency and the arrow keep their size.
            Text(shown)
              // Sized from its length, and shrinking past that if it must: with the number animation it
              // could not shrink at all and was cut to "1234….".
              .font(.system(size: 34 * k * min(1, 6 / CGFloat(max(shown.count, 1))), weight: .bold, design: .rounded)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.5)
              .layoutPriority(1)
            Spacer(minLength: 0)
            // Once there is an amount, the row says it goes on: tap it (or Double Tap) for the category.
            if ready {
              Image(systemName: "arrow.right.circle.fill")
                .font(.system(size: 20 * k, weight: .semibold))
                .alignmentGuide(.firstTextBaseline) { d in d[VerticalAlignment.center] + 6 }
                .transition(.scale(scale: 0.4).combined(with: .opacity))
                .accessibilityHidden(true)
            }
          }
          .padding(.horizontal, 8 * k)
          .foregroundStyle(ready ? Tone.onTint : Color.primary)
        }
        .buttonStyle(RaisedStyle(face: ready ? Tone.tint : Tone.card, under: ready ? Tone.deep : Tone.edge, shape: RoundedRectangle(cornerRadius: 12 * k, style: .continuous), depth: CGSize(width: 2 * k, height: 3 * k)))
        .frame(height: amountHeight)
        .disabled(!ready)
        .animation(.easeOut(duration: 0.2), value: ready)
        .animation(.snappy(duration: 0.18), value: draft.text)
        // Double Tap goes on to the category once there is an amount.
        .handGestureShortcut(.primaryAction, isEnabled: ready)
        .accessibilityLabel(L10n.Watch.amount(amount: "\(shown) \(account?.currency ?? "")"))
        .accessibilityHint(hasAmount ? L10n.Watch.hintNext : L10n.Watch.hintType)
        .accessibilityAddTraits(.isHeader)
      }

      KeypadGrid(keyHeight: keyHeight, gap: gap, k: k, dotOn: draft.text.contains(".") && !draft.onWhole, decimals: KPFormat.decimals(account?.currency ?? ""), palette: palette).equatable()

    }
    // Bottom-aligned: the page's top inset moves during a swipe, its bottom edge does not.
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    .padding(.horizontal, Self.sideInset * k)
    .padding(.bottom, Self.bottomInset)
    .ignoresSafeArea(edges: .bottom)
    // The account, beside the clock where watchOS puts a back button: its currency, and a tap picks another.
    .overlay(alignment: .topLeading) {
      Button { nav.path = NavigationPath([QuickStep.account]) } label: {
        HStack(spacing: 2 * k) {
          Text(account?.currency ?? "").font(.system(size: 14 * k, weight: .bold, design: .rounded))
          if accountCount > 1 { Image(systemName: "chevron.down").font(.system(size: 9 * k, weight: .bold)) }
        }
        .foregroundStyle(Tone.tint)
        .padding(.horizontal, 9 * k).frame(height: 26 * k)
        .accessibilityElement(children: .ignore)
      }
      .buttonStyle(RaisedStyle(face: Tone.card, under: Tone.edge, shape: Capsule(), depth: CGSize(width: 1.5 * k, height: 2 * k)))
      .fixedSize()
      .disabled(accountCount < 2)
      .padding(.leading, 12 * k).padding(.top, 6 * k)
      .ignoresSafeArea(edges: .top)
      .accessibilityLabel(L10n.Watch.History.account + ", " + (account?.name ?? ""))
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(L10n.Watch.addExpense)
    // `@Published` hands a new subscriber the current value, so this also fills the fields in.
    .onReceive(WatchSession.shared.$state) { s in
      if s.defaultAccount != phoneAccount { phoneAccount = s.defaultAccount }
      if s.accounts.count != accountCount { accountCount = s.accounts.count }
      if !s.accounts.isEmpty != hasData { hasData = !s.accounts.isEmpty }
      let p = s.palette ?? .standard
      if p != palette { palette = p }
    }
    }
  }
}

/// The twelve keys. Equatable on the only inputs that shape them, so typing a digit (or a page
/// transition) re-renders the amount row alone instead of twelve buttons with their backgrounds.
/// It writes to the shared draft itself rather than taking a closure, which keeps it comparable.
struct KeypadGrid: View, Equatable {
  let keyHeight: CGFloat
  let gap: CGFloat
  let k: CGFloat
  /// Typing the cents: the "." key is lit, as on the phone.
  let dotOn: Bool
  let decimals: Int
  let palette: KPWatchState.Palette
  private static let rows: [[String]] = [["7", "8", "9"], ["4", "5", "6"], ["1", "2", "3"], [".", "0", "⌫"]]

  static func == (a: KeypadGrid, b: KeypadGrid) -> Bool {
    a.keyHeight == b.keyHeight && a.gap == b.gap && a.k == b.k && a.dotOn == b.dotOn && a.decimals == b.decimals && a.palette == b.palette
  }

  var body: some View {
    VStack(spacing: gap) {
      ForEach(Self.rows, id: \.self) { row in
        HStack(spacing: gap) {
          ForEach(row, id: \.self) { key in KeyButton(key: key, height: keyHeight, k: k, lit: key == "." && dotOn, palette: palette) { tap(key) } }
        }
      }
    }
  }

  private func tap(_ k: String) {
    WKInterfaceDevice.current().play(.click)
    let draft = WatchDraft.shared
    var t = draft.text
    let dot = t.firstIndex(of: ".")
    switch k {
    case "⌫":
      if !t.isEmpty { t.removeLast() }
      if !t.contains(".") { draft.onWhole = false }
    case ".":
      // As on the phone: the first tap types the point, the next ones switch between the cents
      // (the key lit) and the whole part.
      if dot != nil { draft.onWhole.toggle() } else if decimals > 0 { t += t.isEmpty ? "0." : "."; draft.onWhole = false }
    default:
      guard t.filter(\.isNumber).count < 10 else { return }
      if let dot, draft.onWhole {
        let whole = String(t[..<dot])
        t = (whole == "0" ? k : whole + k) + t[dot...]
      } else if let dot {
        if t.distance(from: dot, to: t.endIndex) > decimals { return }
        t += k
      } else {
        t = t == "0" ? k : t + k
      }
    }
    if t != draft.text { draft.text = t }
  }
}

/// One keypad key: raised like the phone's, sinking into its extrusion while pressed. A separate
/// value view so SwiftUI can skip keys whose inputs did not change.
struct KeyButton: View {
  let key: String
  let height: CGFloat
  var k: CGFloat = 1
  var lit = false
  let palette: KPWatchState.Palette
  let action: () -> Void
  /// Concentric with the screen where a key meets its corner, 11 everywhere else.
  private static let shape = ConcentricRectangle(corners: .concentric(minimum: .fixed(11)), isUniform: false)
  var body: some View {
    Button(action: action) {
      Group {
        if key == "⌫" { Image(systemName: "delete.left.fill").foregroundStyle(Color.hex(palette.red)) }
        else { Text(key).foregroundStyle(lit ? Color.hex(palette.onTint) : Color.primary) }
      }
      .font(.system(size: min(28 * k, height * 0.8), weight: .medium, design: .rounded))
    }
    .buttonStyle(KeyStyle(face: lit ? .hex(palette.tint) : .hex(palette.card), under: lit ? .hex(palette.deep) : .hex(palette.edge), shape: Self.shape, height: height, k: k))
    .animation(.easeOut(duration: 0.18), value: lit)
    .frame(maxWidth: .infinity).frame(height: height)
    .accessibilityLabel(key == "⌫" ? L10n.Watch.deleteDigit : key == "." ? L10n.Watch.decimalPoint : key)
    .accessibilityAddTraits(lit ? .isSelected : [])
  }
}

// MARK: - Account

/// The accounts the phone sent, its current one first; picking one sends this entry there.
struct AccountPickView: View {
  @EnvironmentObject var draft: WatchDraft
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    let s = WatchSession.shared.state
    let current = draft.account?.id
    List(s.accounts) { a in
      Button {
        WKInterfaceDevice.current().play(.click)
        draft.accountId = a.id == s.defaultAccount?.id ? nil : a.id
        dismiss()
      } label: {
        HStack {
          VStack(alignment: .leading, spacing: 1) {
            Text(a.name).font(.body.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
            Text(Tone.secret(KPFormat.money(a.balance, a.currency))).font(.caption2).foregroundStyle(.secondary).monospacedDigit()
          }
          Spacer(minLength: 4)
          if a.id == current { Image(systemName: "checkmark").font(.body.weight(.bold)).foregroundStyle(Tone.tint) }
        }
      }
      .accessibilityAddTraits(a.id == current ? .isSelected : [])
    }
    .navigationTitle(L10n.Watch.History.account)
  }
}

// MARK: - Category

/// Same icon + colour the app draws (resolved on the phone by `iconFor`, sent in the state).
struct CategoryIconView: View {
  let symbol: String
  let hex: String?
  var size: CGFloat = 30
  init(category: KPWatchState.Category?, size: CGFloat = 30) {
    symbol = category?.icon ?? (category == nil ? "minus" : "tag.fill"); hex = category?.color; self.size = size
  }
  init(symbol: String, hex: String?, size: CGFloat) { self.symbol = symbol; self.hex = hex; self.size = size }
  var body: some View {
    let color = hex.map(Color.hex) ?? Color.gray
    ZStack {
      RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).fill(color.opacity(0.22))
      Image(systemName: symbol).font(.system(size: size * 0.5, weight: .semibold)).foregroundStyle(color)
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

/// Categories most used first (same order as the app's picker), folder under the name.
/// When the phone knows this spot, its suggestion sits on top marked "Near here".
struct CategoryPickView: View {
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var draft: WatchDraft
  /// The "Add note" row on top: only when logging, not when filing an entry that is being approved.
  var noteRow = false
  /// "expense" or "income": which categories are offered.
  var kind = "expense"
  let pick: (KPWatchState.Category?) -> Void

  var items: [KPWatchState.Category] {
    let ranked = KPRank.categories(session.state.categories, kind: kind)
    guard kind == "expense", let s = session.suggestedCategoryId, let hit = ranked.first(where: { $0.id == s }) else { return ranked }
    return [hit] + ranked.filter { $0.id != s }
  }

  var body: some View {
    let near = kind == "expense" ? session.suggestedCategoryId : nil
    List {
      // A note only sometimes, so it is one optional row rather than a step: dictation or Scribble,
      // and the category is still picked below as always.
      if noteRow {
        TextFieldLink(prompt: Text(L10n.Watch.Category.notePrompt)) {
          HStack(spacing: 8) {
            Image(systemName: draft.note.isEmpty ? "mic.fill" : "text.alignleft").font(.body).foregroundStyle(.secondary).frame(width: 30)
            Text(draft.note.isEmpty ? L10n.Watch.Category.addNote : draft.note).font(.body).lineLimit(2)
              .foregroundStyle(draft.note.isEmpty ? Color.secondary : Color.primary)
          }
        } onSubmit: { draft.note = $0 }
        .accessibilityHint(L10n.Watch.Category.noteHint)
      }
      if items.isEmpty { Text(L10n.Watch.Category.empty).foregroundStyle(.secondary) }
      ForEach(items) { c in
        CategoryRow(category: c, near: c.id == near) { pick(c) }
      }
      Button { pick(nil) } label: {
        HStack(spacing: 8) { CategoryIconView(category: nil); Text(L10n.Watch.Category.none).font(.body).foregroundStyle(.secondary) }
      }
      .accessibilityHint(L10n.Watch.Category.noneHint)
    }
    .navigationTitle(L10n.Watch.Category.title)
  }
}

struct CategoryRow: View {
  let category: KPWatchState.Category
  let near: Bool
  let pick: () -> Void
  var body: some View {
    Button(action: pick) {
      HStack(spacing: 8) {
        CategoryIconView(category: category)
        VStack(alignment: .leading, spacing: 1) {
          Text(category.name).font(.body).lineLimit(1).minimumScaleFactor(0.5).allowsTightening(true)
          HStack(spacing: 4) {
            // The arrow alone says "near here" — the words next to it only squeezed the folder name.
            if near { Image(systemName: "location.fill").font(.footnote.weight(.semibold)).foregroundStyle(.secondary) }
            Text(category.parent_name ?? L10n.Watch.Category.folder).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
          }
        }
      }
    }
    .accessibilityLabel(a11yLabel)
    .accessibilityHint(L10n.Watch.Category.hint)
  }

  private var a11yLabel: String {
    let label = category.parent_name.map { L10n.Watch.Category.inFolder(name: category.name, folder: $0) } ?? L10n.Watch.Category.isFolder(name: category.name)
    return near ? L10n.Watch.Category.near(label: label) : label
  }
}

// MARK: - Tags

/// "No tags" saves at once (first row); tags ranked for the category below; Save appears once some are ticked.
struct TagsPickView: View {
  let category: KPWatchState.Category?
  let amountLabel: String
  let save: ([String]) -> Void
  @State private var chosen: Set<String> = []
  /// Ranked once for this category; hidden tags (meant for other categories) only appear once selected, so re-rank on toggle.
  @State private var ranked: [KPRank.RankedTag] = []
  /// Travel mode: the trip tag starts ticked (the phone adds it anyway; this shows it).
  private let tripTag: String? = WatchSession.shared.state.snapshot?.trip?.tag_id
  private let tripIsEvent = WatchSession.shared.state.snapshot?.trip?.isEvent ?? false

  var saveLabel: String { category.map { L10n.Watch.Tags.saveFor(amount: amountLabel, category: $0.name) } ?? L10n.Watch.Tags.save(amount: amountLabel) }

  var body: some View {
    let first = ranked.filter { $0.rank == 0 }, rest = ranked.filter { $0.rank != 0 }
    List {
      Button { save(tripTag.map { [$0] } ?? []) } label: {
        HStack(spacing: 8) {
          Image(systemName: "checkmark.circle.fill").font(.title3).foregroundStyle(Tone.green)
          VStack(alignment: .leading, spacing: 1) {
            Text(tripTag == nil ? L10n.Watch.Tags.none : tripIsEvent ? L10n.Watch.Tags.eventOnly : L10n.Watch.Tags.tripOnly).font(.body.weight(.semibold))
            Text(amountLabel).font(.caption2).foregroundStyle(.secondary)
          }
        }
      }
      .accessibilityLabel(L10n.Watch.Tags.none)
      .accessibilityHint(saveLabel)
      // Double Tap saves: as it is, until a tag is ticked and the Save button below takes over.
      .handGestureShortcut(.primaryAction, isEnabled: chosen.isEmpty)
      if category != nil && !first.isEmpty {
        Section(L10n.Watch.Tags.usedWith(category: category!.name)) { ForEach(first) { r in tagRow(r) } }
        if !rest.isEmpty { Section(L10n.Watch.Tags.other) { ForEach(rest) { r in tagRow(r) } } }
      } else {
        Section(L10n.Watch.Tags.title) { ForEach(ranked) { r in tagRow(r) } }
      }
    }
    .navigationTitle(L10n.Watch.Tags.title)
    .onAppear { if ranked.isEmpty { rerank() } }
    .toolbar {
      if !chosen.isEmpty {
        ToolbarItem(placement: .bottomBar) {
          // Small on purpose: it sits over the list, so it takes the least room that still reads.
          Button { save(ranked.map(\.tag.id).filter { chosen.contains($0) }) } label: { Label(L10n.Watch.Tags.saveCount(count: chosen.count), systemImage: "checkmark").font(.caption.weight(.semibold)) }
            .buttonStyle(.borderedProminent).tint(Tone.tint).foregroundStyle(Tone.onTint).controlSize(.small)
            .fixedSize()
            .handGestureShortcut(.primaryAction)
            .accessibilityLabel(saveLabel + ", " + L10n.Watch.Tags.count(count: chosen.count))
        }
      }
    }
  }

  private func rerank() {
    let s = WatchSession.shared.state
    ranked = KPRank.tags(s.tags, category: category, categories: s.categories, together: s.together, selected: chosen)
  }

  @ViewBuilder func tagRow(_ r: KPRank.RankedTag) -> some View {
    let on = chosen.contains(r.tag.id)
    Button { toggle(r.tag.id) } label: {
      HStack {
        Text(r.tag.name).font(.body).lineLimit(1).minimumScaleFactor(0.5).allowsTightening(true)
        Spacer()
        // Green like the "No tags" row and the saved confirmation: the accent tick was nearly
        // invisible on the dark watch background.
        Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(on ? Tone.green : Color.secondary)
          .contentTransition(.symbolEffect(.replace))
      }
    }
    .accessibilityLabel(r.tag.name)
    .accessibilityValue(on ? L10n.Watch.Tags.selected : L10n.Watch.Tags.notSelected)
    .accessibilityHint(on ? L10n.Watch.Tags.hintRemove : L10n.Watch.Tags.hintAdd)
    .accessibilityAddTraits(on ? .isSelected : [])
  }

  private func toggle(_ id: String) {
    WKInterfaceDevice.current().play(.click)
    if chosen.contains(id) { chosen.remove(id) } else { chosen.insert(id) }
    rerank()
  }
}

/// Secondary pages have no title bar content: the list starts right under the clock (the bar itself is hidden on the TabView).
struct PageBar: ViewModifier {
  func body(content: Content) -> some View { content.navigationTitle(Text(verbatim: "")) }
}

// MARK: - Pending

/// What the bank's notifications logged and nobody has looked at yet. "Check" goes through them one
/// at a time (`CheckView`); a row opens that one.
struct PendingPage: View {
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var nav: WatchNav

  var body: some View {
    List {
      if session.pending.isEmpty {
        Label(L10n.Watch.Pending.empty, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundStyle(Tone.green)
          .listRowBackground(Color.clear)
      } else {
        VStack(spacing: 8) {
          Text(L10n.Watch.Pending.count(count: session.pending.count))
            .font(.system(.headline, design: .rounded)).foregroundStyle(Tone.orange)
            .contentTransition(.numericText()).frame(maxWidth: .infinity)
          Button { nav.later = []; nav.checkNext(after: nil) } label: {
            Label(L10n.Watch.Pending.start, systemImage: "checkmark.circle")
          }
          .raisedAction()
          .handGestureShortcut(.primaryAction)
        }
        .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 2, bottom: 4, trailing: 2))
        ForEach(session.pending) { p in
          Button { nav.later = []; nav.path.append(QuickStep.check(p.id)) } label: { HistoryRow(item: p.item).equatable() }
            .buttonStyle(.plain)
        }
      }
    }
    .modifier(PageBar())
    .animation(.snappy, value: session.pending.map(\.id))
  }
}

/// One pending entry, and every likely answer a tap away: approve it as it is filed (Double Tap),
/// file it the way this shop was filed before, choose another category, or leave it for later. Each
/// answer moves straight on to the next pending entry.
struct CheckView: View {
  let id: String
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var nav: WatchNav

  var body: some View {
    let all = session.pending
    if let p = all.first(where: { $0.id == id }) {
      let item = p.item
      List {
        VStack(alignment: .leading, spacing: 3) {
          if all.count > 1, let i = all.firstIndex(where: { $0.id == id }) {
            Text(L10n.Watch.Pending.progress(index: String(i + 1), count: String(all.count))).font(.caption2.weight(.semibold)).foregroundStyle(Tone.orange)
          }
          Text(item.amount).font(.system(.title2, design: .rounded).weight(.bold)).monospacedDigit()
            .foregroundStyle(item.transfer ? Color.secondary : item.income ? Tone.green : Color.primary)
            .lineLimit(1).minimumScaleFactor(0.5)
          Text(item.title).font(.footnote.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
          if let b = item.bankNote, b != item.title { Text(b).font(.caption2).foregroundStyle(.secondary).lineLimit(3) }
          Text([p.day, item.time, item.account].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
        }
        .listRowBackground(Color.clear)
        .accessibilityElement(children: .combine)

        if item.transfer {
          answer(icon: nil, title: L10n.Watch.History.approve, tags: []) { session.approve(id) }
        } else if let c = p.current {
          // The guess, or what the automation filed it under: one tap (or Double Tap) and it stands.
          Button { done { session.approve(id) } } label: {
            HStack(spacing: 8) {
              CategoryIconView(category: c, size: 26)
              VStack(alignment: .leading, spacing: 0) {
                Text(L10n.Watch.Pending.keep).font(.system(.footnote, design: .rounded).weight(.bold))
                Text(c.name).font(.caption2).lineLimit(1).minimumScaleFactor(0.6).opacity(0.8)
              }
              Spacer(minLength: 0)
            }
            .padding(.horizontal, 10).padding(.vertical, 6)
            .foregroundStyle(Tone.onTint)
          }
          .buttonStyle(RaisedStyle(face: Tone.tint, under: Tone.deep, shape: RoundedRectangle(cornerRadius: 14, style: .continuous)))
          .frame(minHeight: 50)
          .handGestureShortcut(.primaryAction)
          .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 2, leading: 0, bottom: 4, trailing: 0))
        }

        if !p.options.isEmpty {
          Section(L10n.Watch.Pending.before) {
            ForEach(p.options) { o in
              answer(icon: o.category, title: o.category.name, tags: o.tagIds) { session.approve(id, category: o.category, tagIds: o.tagIds) }
            }
          }
        }
        if !item.transfer {
          Button { nav.path.append(QuickStep.approveCategory(id)) } label: {
            Label(L10n.Watch.Pending.other, systemImage: "square.grid.2x2").font(.footnote.weight(.semibold))
          }
          if p.current == nil {
            Button { done { session.approve(id) } } label: { Label(L10n.Watch.Pending.asIs, systemImage: "checkmark").font(.footnote) }
          }
        }
        if all.count > 1 {
          Button { WKInterfaceDevice.current().play(.click); nav.checkNext(after: id) } label: {
            Label(L10n.Watch.Pending.later, systemImage: "arrow.uturn.forward").font(.footnote).foregroundStyle(.secondary)
          }
        }
      }
      .navigationTitle(Text(verbatim: ""))
    } else {
      // Approved elsewhere (the phone, another tap) while open.
      Color.clear.onAppear { nav.checkNext(after: id) }
    }
  }

  /// Approve, a haptic, and on to the next one.
  private func done(_ approve: () -> Void) {
    approve()
    WKInterfaceDevice.current().play(.success)
    nav.checkNext(after: id)
  }

  @ViewBuilder private func answer(icon: KPWatchState.Category?, title: String, tags: [String], _ act: @escaping () -> Void) -> some View {
    let names = tags.compactMap { t in session.state.tags.first { $0.id == t }?.name }
    Button { done(act) } label: {
      HStack(spacing: 8) {
        if let icon { CategoryIconView(category: icon, size: 26) } else { Image(systemName: "checkmark.circle.fill").font(.title3).foregroundStyle(Tone.green) }
        VStack(alignment: .leading, spacing: 1) {
          Text(title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.6)
          if !names.isEmpty { Text(names.joined(separator: ", ")).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.6) }
        }
      }
    }
    .accessibilityLabel(([title] + names).joined(separator: ", "))
  }
}

// MARK: - History

struct HistoryPage: View {
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var nav: WatchNav

  var body: some View {
    List {
      if let p = session.problem {
        Label(p, systemImage: "exclamationmark.triangle.fill").font(.footnote.weight(.semibold))
          .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.vertical, 7)
          .background(Color.orange.opacity(0.25), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
          .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
      }
      if session.historyDays.isEmpty {
        Text(session.hasData ? L10n.Watch.History.empty : L10n.Watch.syncOnce).font(.footnote).foregroundStyle(.secondary)
      }
      ForEach(session.historyDays) { d in
        Section(d.label) {
          // `.equatable()`: a row whose item did not change is not re-rendered when the session
          // publishes (a reachability flip, a location fix) — including during a page swipe.
          ForEach(d.rows) { item in
            Button { nav.path.append(QuickStep.entry(item.id)) } label: { HistoryRow(item: item).equatable() }
              .buttonStyle(.plain)
              // A full swipe does nothing by itself: approving takes the tap on the button it shows.
              .swipeActions(edge: .leading, allowsFullSwipe: false) {
                if item.pending && !item.queued {
                  Button { session.approve(item.id); WKInterfaceDevice.current().play(.success) } label: { Label(L10n.Watch.History.approve, systemImage: "checkmark") }.tint(Tone.green)
                }
              }
          }
        }
      }
    }
    .modifier(PageBar())
    .refreshable { session.refresh(force: true) }
  }
}

/// One entry from History: what it is, and what can be done about it from the wrist — approving a
/// pending one (as it is, or filed under a category first). Below that, the rest of what the phone
/// knows about it: account, the bank's original amount, notes and the place. Nothing is deleted from the watch.
struct EntryView: View {
  let id: String
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var nav: WatchNav
  @Environment(\.dismiss) private var dismiss

  var item: WatchSession.HistoryItem? { session.historyDays.lazy.flatMap(\.rows).first { $0.id == id } }

  var body: some View {
    if let item {
      List {
        VStack(alignment: .leading, spacing: 3) {
          Text(item.amount).font(.system(.title2, design: .rounded).weight(.semibold)).monospacedDigit()
            .foregroundStyle(item.transfer ? Color.secondary : item.income ? Tone.green : Color.primary)
            .lineLimit(1).minimumScaleFactor(0.6)
          Text(item.title).font(.footnote.weight(.semibold)).lineLimit(3)
          Text([item.path, item.time].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary).lineLimit(2)
          if item.pending { Label(L10n.Watch.History.pendingLabel, systemImage: "hourglass").font(.caption2.weight(.semibold)).foregroundStyle(.orange) }
          if !item.tags.isEmpty { TagPills(tags: item.tags) }
        }
        .listRowBackground(Color.clear)
        .accessibilityElement(children: .combine)

        if item.pending && !item.queued {
          Button { session.approve(id); WKInterfaceDevice.current().play(.success); dismiss() } label: {
            Label(L10n.Watch.History.approve, systemImage: "checkmark.circle.fill")
          }
          .raisedAction()
          .handGestureShortcut(.primaryAction)
          .listRowBackground(Color.clear)
          if !item.transfer {
            Button { nav.path.append(QuickStep.approveCategory(id)) } label: { Label(L10n.Watch.History.approveAs, systemImage: "folder") }
          }
        }
        if item.transfer {
          Text(L10n.Watch.History.transferOnPhone).font(.footnote).foregroundStyle(.secondary).listRowBackground(Color.clear)
        }
        if !item.account.isEmpty { EntryDetail(label: L10n.Watch.History.account, value: item.account) }
        if let o = item.original { EntryDetail(label: L10n.Watch.History.original, value: o) }
        // The title is already the note's first line when there is no payee; repeating it alone says nothing.
        if let n = item.note, n != item.title { EntryDetail(label: L10n.Watch.History.note, value: n) }
        if let b = item.bankNote, b != item.title { EntryDetail(label: L10n.Watch.History.bankNote, value: b) }
        if item.place != nil || (item.lat != nil && item.lon != nil) {
          VStack(alignment: .leading, spacing: 4) {
            Text(L10n.Watch.History.place).font(.caption2).foregroundStyle(.secondary)
            if let p = item.place { Text(p).font(.footnote) }
            if let lat = item.lat, let lon = item.lon {
              let at = CLLocationCoordinate2D(latitude: lat, longitude: lon)
              // Not interactive: dragging it would fight the list's scrolling.
              Map(initialPosition: .camera(MapCamera(centerCoordinate: at, distance: 800)), interactionModes: []) {
                Marker(item.place ?? "", systemImage: item.icon, coordinate: at).tint(item.color.map(Color.hex) ?? .gray)
              }
              .frame(height: 110)
              .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
          }
          .accessibilityElement(children: .combine)
        }
      }
    } else {
      // Gone (deleted on the phone, or past yesterday) while open: nothing left to act on.
      Color.clear.onAppear { dismiss() }
    }
  }
}

/// A small label over a value, on an entry's page.
struct EntryDetail: View {
  let label: String
  let value: String
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(label).font(.caption2).foregroundStyle(.secondary)
      Text(value).font(.footnote)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Category icon, title with amount, then "folder › category · time". A pure value view:
/// everything it shows was formatted once in `WatchSession.rebuildHistory`.
struct HistoryRow: View, Equatable {
  let item: WatchSession.HistoryItem

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      if item.transfer {
        ZStack { RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.gray.opacity(0.22)); Image(systemName: "arrow.left.arrow.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(.gray) }
          .frame(width: 28, height: 28).accessibilityHidden(true)
      } else {
        CategoryIconView(symbol: item.icon, hex: item.color, size: 28)
      }
      // Single lines that shrink to fit: nothing wraps, nothing is cut off.
      VStack(alignment: .leading, spacing: 2) {
        // Wraps rather than shrinking past reading size (a long note shrank to about 9 pt).
        Text(item.title).font(.footnote.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(item.amount).font(.footnote.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
            .foregroundStyle(item.transfer ? Color.secondary : item.income ? Tone.green : Color.primary)
          Spacer(minLength: 4)
          if item.queued { Image(systemName: "clock").font(.caption2).foregroundStyle(.orange) }
          if item.pending { Image(systemName: "hourglass").font(.caption2).foregroundStyle(.secondary) }
        }
        Text(item.path).font(.caption2).foregroundStyle(item.queued ? Tone.orange : .secondary).fixedSize(horizontal: false, vertical: true)
        if !item.tags.isEmpty { TagPills(tags: item.tags) }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(item.accessibility)
  }
}

/// The transaction's tags as small tinted pills (tag colour from the phone, gray when none).
/// One line that shrinks rather than wraps, like the rest of the row.
struct TagPills: View {
  let tags: [WatchSession.TagChip]
  var body: some View {
    HStack(spacing: 3) {
      ForEach(tags) { t in
        let color = Color.hex(KPTagColor.hex(t.name, t.color))
        Text(t.name)
          .font(.system(size: 10, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6).allowsTightening(true)
          .padding(.horizontal, 5).padding(.vertical, 1.5)
          .background(color.opacity(0.22), in: Capsule())
          .foregroundStyle(color)
      }
    }
    .padding(.top, 1)
  }
}

// MARK: - Budgets

struct BudgetsPage: View {
  @EnvironmentObject var session: WatchSession
  var snapshot: KPSnapshot? { session.state.snapshot }

  var body: some View {
    List {
      if let t = snapshot?.trip {
        Section(t.isEvent ? L10n.Watch.Budgets.event : L10n.Watch.Budgets.travel) {
          VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
              Image(systemName: t.symbol).font(.caption2).foregroundStyle(t.isEvent ? .pink : Tone.tint)
              Text(t.name).font(.footnote).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.5)
            }
            // No limit: only the total, with nothing to fill a bar against (core `tripLimited`).
            if t.limited {
              Text(L10n.Budget.left(amount: Tone.secret(KPFormat.money(t.remaining, t.currency, decimals: 0)))).font(.system(.body, design: .rounded).weight(.semibold)).monospacedDigit().foregroundStyle(t.remaining < 0 ? Tone.red : Color.primary)
              BudgetGauge(ratio: t.ratio, tint: t.remaining < 0 ? Tone.red : t.ratio > 0.85 ? Tone.orange : t.isEvent ? .pink : Tone.tint)
            } else {
              Text(L10n.Budget.spent(amount: Tone.secret(KPFormat.money(t.spent, t.currency, decimals: 0)))).font(.system(.body, design: .rounded).weight(.semibold)).monospacedDigit()
            }
            Text(t.allowance.map { "\(t.dayLabel) · " + L10n.Budget.perDay(amount: Tone.secret(KPFormat.money(max(0, $0), t.currency, decimals: 0))) } ?? t.dayLabel).font(.caption2).foregroundStyle(.secondary)
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(!t.limited
            ? (t.isEvent
              ? L10n.Watch.Budgets.eventSpentA11y(name: t.name, amount: KPFormat.money(t.spent, t.currency, decimals: 0), day: t.dayLabel)
              : L10n.Watch.Budgets.travelSpentA11y(name: t.name, amount: KPFormat.money(t.spent, t.currency, decimals: 0), day: t.dayLabel))
            : t.isEvent
            ? L10n.Watch.Budgets.eventA11y(name: t.name, amount: KPFormat.money(t.remaining, t.currency, decimals: 0), day: t.dayLabel)
            : L10n.Watch.Budgets.travelA11y(name: t.name, amount: KPFormat.money(t.remaining, t.currency, decimals: 0), day: t.dayLabel))
        }
      }
      if let s = snapshot, !s.budgets.isEmpty {
        Section {
          ForEach(s.budgets) { b in
            VStack(alignment: .leading, spacing: 4) {
              Text(b.name).font(.footnote).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.5).allowsTightening(true)
              Text(L10n.Budget.left(amount: Tone.secret(KPFormat.money(b.remaining, b.currency, decimals: 0)))).font(.system(.body, design: .rounded).weight(.semibold)).monospacedDigit().foregroundStyle(b.remaining < 0 ? Tone.red : Color.primary)
              BudgetGauge(ratio: b.ratio, tint: b.remaining < 0 ? Tone.red : b.ratio > 0.85 ? Tone.orange : Tone.green)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L10n.Watch.Budgets.budgetA11y(name: b.name, amount: KPFormat.money(b.remaining, b.currency, decimals: 0)))
          }
        } header: {
          // One line: the period's dates wrapped and left "Dec" alone under it.
          Text(s.month).lineLimit(1).minimumScaleFactor(0.7)
        }
      } else if snapshot?.trip == nil {
        Text(session.hasData ? L10n.Watch.Budgets.empty : L10n.Watch.syncOnce).font(.footnote).foregroundStyle(.secondary)
      }
    }
    .modifier(PageBar())
  }
}

/// How much of a budget is spent, as the system's capacity gauge. Full once it is over: the amount
/// above it already says by how much, in red.
struct BudgetGauge: View {
  let ratio: Double
  let tint: Color
  var body: some View {
    Gauge(value: min(max(ratio, 0), 1)) { EmptyView() }
      .gaugeStyle(.linearCapacity).tint(tint)
      .accessibilityHidden(true)
  }
}

// MARK: - Status

/// iPhone connection, pending watch entries and the last save; "Refresh" asks the phone for fresh data.
struct StatusPage: View {
  @EnvironmentObject var session: WatchSession

  var updatedAt: String {
    guard let d = KPFormat.parseIso(session.state.generated_at) else { return L10n.Watch.Status.never }
    let t = KPFormat.timePrinter.string(from: d)
    return Calendar.current.isDateInToday(d) ? t : KPFormat.dayLabel(String(session.state.generated_at.prefix(10))) + " " + t
  }

  var body: some View {
    List {
      HStack {
        Spacer(minLength: 0)
        Button { session.refresh(force: true) } label: {
          HStack(spacing: 8) {
            if session.loading { ProgressView().controlSize(.small) } else { Image(systemName: "arrow.triangle.2.circlepath").font(.title3) }
            Text(session.loading ? L10n.Watch.Status.refreshing : L10n.Watch.Status.refresh).font(.body.weight(.semibold))
          }
          .padding(.horizontal, 14).frame(minHeight: 40)
        }
        .raisedAction().disabled(session.loading).fixedSize()
        .accessibilityHint(L10n.Watch.Status.refreshHint)
        Spacer(minLength: 0)
      }
      .listRowBackground(Color.clear).listRowInsets(EdgeInsets())

      Section(L10n.Watch.Status.title) {
        StatusRow(icon: session.reachable ? "iphone" : "iphone.slash", tint: session.reachable ? .green : .orange,
                  title: session.reachable ? L10n.Watch.Status.connected : L10n.Watch.Status.unreachable,
                  detail: session.reachable ? L10n.Watch.Status.connectedDetail : L10n.Watch.Status.unreachableDetail)
        StatusRow(icon: "clock.arrow.circlepath", tint: .secondary, title: L10n.Watch.Status.data, detail: updatedAt)
        StatusRow(icon: session.queued.isEmpty ? "checkmark.circle" : "tray.full", tint: session.queued.isEmpty ? .green : .orange,
                  title: session.queued.isEmpty ? L10n.Watch.Status.nothingWaiting : L10n.Watch.Status.waiting(count: session.queued.count),
                  detail: session.queued.isEmpty ? L10n.Watch.Status.nothingWaitingDetail : L10n.Watch.Status.waitingDetail)
        if let w = session.lastWrite {
          StatusRow(icon: w.ok ? "checkmark.circle" : "xmark.octagon", tint: w.ok ? .green : .red, title: w.text,
                    detail: L10n.Watch.Status.lastEntry)
        }
      }
    }
    .modifier(PageBar())
  }
}

struct StatusRow: View {
  let icon: String; let tint: Color; let title: String; let detail: String
  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: icon).font(.body).foregroundStyle(tint).frame(width: 22)
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.footnote.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
        Text(detail).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      }
    }
    .accessibilityElement(children: .ignore).accessibilityLabel(Text(verbatim: "\(title). \(detail)"))
  }
}

extension Color {
  /// "#RRGGBB" → Color; anything else → gray.
  static func hex(_ s: String) -> Color {
    var h = s.trimmingCharacters(in: .whitespaces); if h.hasPrefix("#") { h.removeFirst() }
    guard h.count == 6, let v = UInt32(h, radix: 16) else { return .gray }
    return Color(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
  }
}

// MARK: - Look

/// The app's colour theme on the wrist: the dark side of whatever theme the phone is in, sent with
/// the state (`palette`), Graphite until the phone has said.
@MainActor
enum Tone {
  static var palette: KPWatchState.Palette { WatchSession.shared.state.palette ?? .standard }
  static var tint: Color { .hex(palette.tint) }
  static var onTint: Color { .hex(palette.onTint) }
  static var card: Color { .hex(palette.card) }
  static var deep: Color { .hex(palette.deep) }
  static var edge: Color { .hex(palette.edge) }
  static var red: Color { .hex(palette.red) }
  static var green: Color { .hex(palette.green) }
  static var orange: Color { .hex(palette.orange) }
  /// Private mode: a total, a budget or a balance is drawn as dots; single entries stay readable.
  static func secret(_ s: String) -> String { WatchSession.shared.state.private_mode == true ? "•••" : s }
}

/// The phone's raised control, on the watch: a face over a solid extrusion down and to the right,
/// both inside the button's own frame. Pressed, the face sinks into the extrusion (90 ms in, 160 ms
/// out); with Reduce Motion it dims instead. Flat (`depth` zero) it only dims.
struct RaisedStyle<S: Shape>: ButtonStyle {
  var face: Color
  var under: Color
  var shape: S
  var depth = CGSize(width: 2, height: 3)

  func makeBody(configuration: Configuration) -> some View {
    RaisedBody(label: configuration.label, pressed: configuration.isPressed, face: face, under: under, shape: shape, depth: depth)
  }
}

struct RaisedBody<Label: View, S: Shape>: View {
  let label: Label
  let pressed: Bool
  let face: Color, under: Color
  let shape: S
  let depth: CGSize
  @Environment(\.accessibilityReduceMotion) private var reduced
  @Environment(\.isEnabled) private var enabled

  var body: some View {
    let sink = pressed && !reduced
    ZStack(alignment: .topLeading) {
      shape.fill(under).padding(.leading, depth.width).padding(.top, depth.height)
      label
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(face, in: shape)
        .contentShape(shape)
        .padding(.trailing, depth.width).padding(.bottom, depth.height)
        .offset(x: sink ? depth.width : 0, y: sink ? depth.height : 0)
        .opacity(pressed && (reduced || depth == .zero) ? 0.6 : 1)
    }
    .opacity(enabled ? 1 : 0.4)
    .animation(.easeOut(duration: pressed ? 0.09 : 0.16), value: pressed)
  }
}

/// A keypad key: raised, and while pressed a larger copy of it stands above the finger, as on the
/// iPhone's keyboard, so the key under a fingertip on a small screen is still seen.
struct KeyStyle<S: Shape>: ButtonStyle {
  var face: Color
  var under: Color
  var shape: S
  var height: CGFloat
  var k: CGFloat = 1
  func makeBody(configuration: Configuration) -> some View {
    let pressed = configuration.isPressed
    RaisedBody(label: configuration.label, pressed: pressed, face: face, under: under, shape: shape, depth: CGSize(width: 1 * k, height: 2 * k))
      .overlay(alignment: .top) {
        if pressed {
          // Wider and taller than the key, the digit nearly twice its size, standing clear above the fingertip.
          configuration.label
            .scaleEffect(1.9)
            .frame(maxWidth: .infinity).frame(height: height * 1.5)
            .background(RoundedRectangle(cornerRadius: 14 * k, style: .continuous).fill(face.mix(with: .white, by: 0.16)))
            .overlay(RoundedRectangle(cornerRadius: 14 * k, style: .continuous).stroke(under, lineWidth: 1.5))
            .shadow(color: .black.opacity(0.6), radius: 6, y: 3)
            .padding(.horizontal, -8 * k)
            .offset(y: -height * 1.45)
            .transition(.scale(scale: 0.6, anchor: .bottom).combined(with: .opacity))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
      }
      .zIndex(pressed ? 1 : 0)
      .animation(.snappy(duration: 0.12), value: pressed)
  }
}

extension View {
  /// A raised pill for the one action a screen is about (Refresh, Approve, Save).
  func raisedAction(_ face: Color? = nil, text: Color? = nil) -> some View {
    self.font(.system(.body, design: .rounded).weight(.semibold))
      .foregroundStyle(text ?? Tone.onTint)
      .frame(minHeight: 40)
      .buttonStyle(RaisedStyle(face: face ?? Tone.tint, under: face == nil ? Tone.deep : Tone.edge, shape: Capsule()))
  }
}
