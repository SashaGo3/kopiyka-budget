import Combine
import MapKit
import SwiftUI
import WatchKit

struct ContentView: View {
  @EnvironmentObject var nav: WatchNav
  @State private var hasPending = !WatchSession.shared.pending.isEmpty

  var body: some View {
    GeometryReader { screen in
      let room = screen.size.height + screen.safeAreaInsets.bottom - LogPage.bottomInset
      let scale = min(1.05, max(0.7, screen.size.width / 211))
      NavigationStack(path: $nav.path) {
        TabView(selection: $nav.page) {
          LogPage(room: room, k: scale).tag(0)
          if hasPending { PendingPage().tag(4) }
          HistoryPage().tag(1)
          BudgetsPage().tag(2)
          StatusPage().tag(3)
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(for: QuickStep.self) { step in
          let session = WatchSession.shared
          switch step {
          case .category:
            CategoryPickView(noteRow: true, kind: WatchDraft.shared.income ? "income" : "expense") { cat in
              let ranked = KPRank.tags(session.state.tags, category: cat, categories: session.state.categories, together: session.state.together)
              if ranked.isEmpty { save(category: cat, tags: []) } else { nav.path.append(QuickStep.tags(cat?.id)) }
            }
          case .tags(let catId):
            TagsPickView(category: session.state.category(catId), amountLabel: amountLabel) { tags in save(category: session.state.category(catId), tags: tags) }
          case .entry(let id):
            EntryView(id: id)
          case .approveCategory(let id):
            CategoryPickView(noteRow: false, kind: (session.pending.first { $0.id == id }?.item.income ?? false) ? "income" : "expense") { cat in
              session.approve(id, category: cat)
              WKInterfaceDevice.current().play(.success)
              if nav.page == 4 { nav.checkNext(after: id) } else { nav.path = NavigationPath() }
            }
          case .account:
            AccountPickView()
          case .check(let id):
            CheckView(id: id).id(id)
          }
        }
      }
      .onReceive(WatchSession.shared.$pending.map { !$0.isEmpty }.removeDuplicates()) { any in
        if any != hasPending { hasPending = any }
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

enum QuickStep: Hashable { case category, tags(String?), entry(String), approveCategory(String), check(String), account }

struct LogPage: View {
  let room: CGFloat
  @EnvironmentObject var draft: WatchDraft
  @EnvironmentObject var nav: WatchNav

  @State private var phoneAccount: KPWatchState.Account? = WatchSession.shared.state.defaultAccount
  @State private var accountCount = WatchSession.shared.state.accounts.count
  private var account: KPWatchState.Account? {
    draft.accountId.flatMap { id in WatchSession.shared.state.accounts.first { $0.id == id } } ?? phoneAccount
  }
  @State private var hasData = WatchSession.shared.hasData
  @State private var palette: KPWatchState.Palette = WatchSession.shared.state.palette ?? .standard

  let k: CGFloat
  private var amountHeight: CGFloat { 44 * k }
  private var gap: CGFloat { 6 * k }
  private var amountGap: CGFloat { 8 * k }

  static let bottomInset: CGFloat = 16
  static let sideInset: CGFloat = 9
  var shown: String { draft.text.isEmpty ? "0" : draft.text }
  var hasAmount: Bool { draft.value > 0 }

  var body: some View {
    let keyHeight = max(20, min(48 * k, (room - amountHeight - amountGap - gap * 3) / 4))
    let ready = hasAmount && account != nil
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
            AmountText(text: draft.text, decimals: KPFormat.decimals(account?.currency ?? ""), size: 34 * k, ready: ready)
              .layoutPriority(1)
            Spacer(minLength: 0)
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
        .handGestureShortcut(.primaryAction, isEnabled: ready)
        .accessibilityLabel(L10n.Watch.amount(amount: "\(shown) \(account?.currency ?? "")"))
        .accessibilityHint(hasAmount ? L10n.Watch.hintNext : L10n.Watch.hintType)
        .accessibilityAddTraits(.isHeader)
      }

      KeypadGrid(keyHeight: keyHeight, gap: gap, k: k, dotOn: draft.text.contains(".") && !draft.onWhole, decimals: KPFormat.decimals(account?.currency ?? ""), palette: palette).equatable()

    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    .padding(.horizontal, Self.sideInset * k)
    .padding(.bottom, Self.bottomInset)
    .ignoresSafeArea(edges: .bottom)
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
      .padding(.leading, 28 * k).padding(.top, 6 * k)
      .ignoresSafeArea(edges: .top)
      .accessibilityLabel(L10n.Watch.History.account + ", " + (account?.name ?? ""))
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(L10n.Watch.addExpense)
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

struct KeypadGrid: View, Equatable {
  let keyHeight: CGFloat
  let gap: CGFloat
  let k: CGFloat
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

struct KeyButton: View {
  let key: String
  let height: CGFloat
  var k: CGFloat = 1
  var lit = false
  let palette: KPWatchState.Palette
  let action: () -> Void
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
            Text(a.name).font(Look.title(.body)).fixedSize(horizontal: false, vertical: true)
            Text(Tone.secret(KPFormat.money(a.balance, a.currency))).font(.caption2).foregroundStyle(.secondary).monospacedDigit()
          }
          Spacer(minLength: 4)
          if a.id == current { Image(systemName: "checkmark.circle.fill").font(.title3).foregroundStyle(Tone.tint) }
        }
      }
      .cardRow()
      .accessibilityAddTraits(a.id == current ? .isSelected : [])
    }
    .navigationTitle(L10n.Watch.History.account)
  }
}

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

struct CategoryPickView: View {
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var draft: WatchDraft
  var noteRow = false
  var kind = "expense"
  let pick: (KPWatchState.Category?) -> Void

  var items: [KPWatchState.Category] {
    let ranked = KPRank.categories(session.state.categories, kind: kind)
    guard kind == "expense", let s = session.suggestedCategoryId, let hit = ranked.first(where: { $0.id == s }) else { return ranked }
    return [hit] + ranked.filter { $0.id != s }
  }

  var amountLabel: String {
    (draft.income ? "+" : "−") + KPFormat.money(draft.value, draft.account?.currency ?? session.state.defaultAccount?.currency ?? "")
  }

  var body: some View {
    let near = kind == "expense" ? session.suggestedCategoryId : nil
    List {
      if noteRow {
        Text(amountLabel).font(Look.number(.title3)).lineLimit(1).minimumScaleFactor(0.5)
          .foregroundStyle(draft.income ? Tone.green : Color.primary)
          .frame(maxWidth: .infinity, alignment: .leading).plainRow()
        TextFieldLink(prompt: Text(L10n.Watch.Category.notePrompt)) {
          HStack(spacing: 8) {
            Image(systemName: draft.note.isEmpty ? "mic.fill" : "text.alignleft").font(.body).foregroundStyle(.secondary).frame(width: 30)
            Text(draft.note.isEmpty ? L10n.Watch.Category.addNote : draft.note).font(.body).lineLimit(2)
              .foregroundStyle(draft.note.isEmpty ? Color.secondary : Color.primary)
          }
        } onSubmit: { draft.note = $0 }
        .cardRow()
        .accessibilityHint(L10n.Watch.Category.noteHint)
      }
      if items.isEmpty { Text(L10n.Watch.Category.empty).foregroundStyle(.secondary) }
      ForEach(items) { c in
        CategoryRow(category: c, near: c.id == near) { pick(c) }.cardRow()
      }
      Button { pick(nil) } label: {
        HStack(spacing: 8) { CategoryIconView(category: nil); Text(L10n.Watch.Category.none).font(Look.title(.body)).foregroundStyle(.secondary) }
      }
      .cardRow()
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
          Text(category.name).font(Look.title(.body)).lineLimit(1).minimumScaleFactor(0.5).allowsTightening(true)
          HStack(spacing: 4) {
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

struct TagsPickView: View {
  let category: KPWatchState.Category?
  let amountLabel: String
  let save: ([String]) -> Void
  @State private var chosen: Set<String> = []
  @State private var ranked: [KPRank.RankedTag] = []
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
            Text(tripTag == nil ? L10n.Watch.Tags.none : tripIsEvent ? L10n.Watch.Tags.eventOnly : L10n.Watch.Tags.tripOnly).font(Look.title(.body))
            Text(amountLabel).font(.caption2).foregroundStyle(.secondary)
          }
        }
      }
      .cardRow()
      .accessibilityLabel(L10n.Watch.Tags.none)
      .accessibilityHint(saveLabel)
      .handGestureShortcut(.primaryAction, isEnabled: chosen.isEmpty)
      if category != nil && !first.isEmpty {
        Section { ForEach(first) { r in tagRow(r) } } header: { SectionLabel(text: L10n.Watch.Tags.usedWith(category: category!.name)) }
        if !rest.isEmpty { Section { ForEach(rest) { r in tagRow(r) } } header: { SectionLabel(text: L10n.Watch.Tags.other) } }
      } else {
        Section { ForEach(ranked) { r in tagRow(r) } } header: { SectionLabel(text: L10n.Watch.Tags.title) }
      }
    }
    .navigationTitle(L10n.Watch.Tags.title)
    .onAppear { if ranked.isEmpty { rerank() } }
    .toolbar {
      if !chosen.isEmpty {
        ToolbarItem(placement: .bottomBar) {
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
        Text(r.tag.name).font(Look.title(.body)).lineLimit(1).minimumScaleFactor(0.5).allowsTightening(true)
        Spacer()
        Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(on ? Tone.tint : Color.secondary)
          .contentTransition(.symbolEffect(.replace))
      }
    }
    .cardRow()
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

struct PageBar: ViewModifier {
  func body(content: Content) -> some View { content.navigationTitle(Text(verbatim: "")) }
}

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
            .font(Look.number(.headline)).foregroundStyle(Tone.orange)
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
            .cardRow()
        }
      }
    }
    .modifier(PageBar())
    .animation(.snappy, value: session.pending.map(\.id))
  }
}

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
            Label(L10n.Watch.Pending.other, systemImage: "square.grid.2x2").font(Look.title(.footnote))
          }
          .cardRow()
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
      Color.clear.onAppear { nav.checkNext(after: id) }
    }
  }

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
    .cardRow()
    .accessibilityLabel(([title] + names).joined(separator: ", "))
  }
}

struct HistoryPage: View {
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var nav: WatchNav

  var body: some View {
    List {
      if let p = session.problem {
        Label(p, systemImage: "exclamationmark.triangle.fill").font(.footnote.weight(.semibold))
          .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.vertical, 7)
          .background(Tone.orange.opacity(0.25), in: RoundedRectangle(cornerRadius: Look.radius, style: .continuous))
          .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
      }
      if session.historyDays.isEmpty {
        Text(session.hasData ? L10n.Watch.History.empty : L10n.Watch.syncOnce).font(.footnote).foregroundStyle(.secondary).plainRow()
      }
      ForEach(session.historyDays) { d in
        Section {
          ForEach(d.rows) { item in
            Button { nav.path.append(QuickStep.entry(item.id)) } label: { HistoryRow(item: item).equatable() }
              .buttonStyle(.plain)
              .cardRow()
              .swipeActions(edge: .leading, allowsFullSwipe: false) {
                if item.pending && !item.queued {
                  Button { session.approve(item.id); WKInterfaceDevice.current().play(.success) } label: { Label(L10n.Watch.History.approve, systemImage: "checkmark") }.tint(Tone.green)
                }
              }
          }
        } header: { SectionLabel(text: d.label) }
      }
    }
    .modifier(PageBar())
    .refreshable { session.refresh(force: true) }
  }
}

extension Color {
  static func hex(_ s: String) -> Color {
    var h = s.trimmingCharacters(in: .whitespaces); if h.hasPrefix("#") { h.removeFirst() }
    guard h.count == 6, let v = UInt32(h, radix: 16) else { return .gray }
    return Color(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
  }
}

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
  static func secret(_ s: String) -> String { WatchSession.shared.state.private_mode == true ? "•••" : s }
}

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
  func raisedAction(_ face: Color? = nil, text: Color? = nil) -> some View {
    self.font(.system(.body, design: .rounded).weight(.semibold))
      .foregroundStyle(text ?? Tone.onTint)
      .frame(minHeight: 40)
      .buttonStyle(RaisedStyle(face: face ?? Tone.tint, under: face == nil ? Tone.deep : Tone.edge, shape: Capsule()))
  }
}
