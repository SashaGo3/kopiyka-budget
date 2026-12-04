import MapKit
import SwiftUI
import WatchKit

enum Look {
  static let radius: CGFloat = 16
  static func title(_ style: Font.TextStyle = .footnote) -> Font { .system(style, design: .rounded).weight(.semibold) }
  static func number(_ style: Font.TextStyle) -> Font { .system(style, design: .rounded).weight(.bold).monospacedDigit() }
}

extension View {
  func cardRow(top: CGFloat = 8, bottom: CGFloat = 8) -> some View {
    listRowBackground(RoundedRectangle(cornerRadius: Look.radius, style: .continuous).fill(Tone.card))
      .listRowInsets(EdgeInsets(top: top, leading: 10, bottom: bottom, trailing: 10))
  }
  func plainRow() -> some View {
    listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 2, leading: 2, bottom: 2, trailing: 2))
  }
}

struct SectionLabel: View {
  let text: String
  var body: some View {
    Text(text.uppercased()).font(.system(size: 11, weight: .semibold, design: .rounded)).tracking(0.4)
      .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
  }
}

struct BudgetBar: View {
  let ratio: Double
  let tint: Color
  var body: some View {
    GeometryReader { g in
      ZStack(alignment: .leading) {
        Capsule().fill(tint.opacity(0.2))
        Capsule().fill(tint).frame(width: max(5, g.size.width * min(max(ratio, 0), 1)))
      }
    }
    .frame(height: 5)
    .accessibilityHidden(true)
  }
}

struct BudgetRow: View {
  let symbol: String
  let color: Color
  let name: String
  let amount: String
  let detail: String?
  let ratio: Double?
  let over: Bool

  var body: some View {
    let tint = over ? Tone.red : (ratio ?? 0) > 0.85 ? Tone.orange : color
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 8) {
        ZStack {
          RoundedRectangle(cornerRadius: 8, style: .continuous).fill(color.opacity(0.22))
          Image(systemName: symbol).font(.system(size: 13, weight: .semibold)).foregroundStyle(color)
        }
        .frame(width: 26, height: 26)
        VStack(alignment: .leading, spacing: 0) {
          Text(name).font(.system(.caption2, design: .rounded).weight(.semibold)).foregroundStyle(.secondary)
            .lineLimit(2).fixedSize(horizontal: false, vertical: true)
          Text(amount).font(Look.number(.headline)).foregroundStyle(over ? Tone.red : Color.primary)
            .lineLimit(1).minimumScaleFactor(0.6)
        }
      }
      if let ratio { BudgetBar(ratio: ratio, tint: tint) }
      if let detail { Text(detail).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
    }
  }
}

struct DashedLine: View {
  var body: some View {
    Line().stroke(style: StrokeStyle(lineWidth: 1, dash: [3, 3])).foregroundStyle(Color.secondary.opacity(0.5)).frame(height: 1)
  }
  struct Line: Shape {
    func path(in r: CGRect) -> Path { var p = Path(); p.move(to: CGPoint(x: 0, y: r.midY)); p.addLine(to: CGPoint(x: r.maxX, y: r.midY)); return p }
  }
}

struct ReceiptShape: Shape {
  var radius: CGFloat = 14
  var tooth: CGFloat = 8
  func path(in r: CGRect) -> Path {
    var p = Path()
    let depth = tooth / 2
    p.move(to: CGPoint(x: 0, y: radius))
    p.addArc(center: CGPoint(x: radius, y: radius), radius: radius, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
    p.addLine(to: CGPoint(x: r.maxX - radius, y: 0))
    p.addArc(center: CGPoint(x: r.maxX - radius, y: radius), radius: radius, startAngle: .degrees(270), endAngle: .degrees(0), clockwise: false)
    p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - depth))
    let count = max(1, Int((r.width / tooth).rounded()))
    let step = r.width / CGFloat(count)
    for i in 0..<count {
      let x = r.maxX - CGFloat(i) * step
      p.addLine(to: CGPoint(x: x - step / 2, y: r.maxY))
      p.addLine(to: CGPoint(x: x - step, y: r.maxY - depth))
    }
    p.closeSubpath()
    return p
  }
}

struct ReceiptLine: View {
  let label: String
  let value: String
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      Text(label).font(.caption2).foregroundStyle(.secondary)
      Spacer(minLength: 4)
      Text(value).font(.caption2.weight(.medium)).multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
    }
    .accessibilityElement(children: .combine)
  }
}

struct EntryView: View {
  let id: String
  @EnvironmentObject var session: WatchSession
  @EnvironmentObject var nav: WatchNav
  @Environment(\.dismiss) private var dismiss

  var found: (day: String, item: WatchSession.HistoryItem)? {
    for d in session.historyDays { if let i = d.rows.first(where: { $0.id == id }) { return (KPFormat.fullDay(d.id), i) } }
    return nil
  }

  var body: some View {
    if let (day, item) = found {
      ScrollView {
        VStack(spacing: 10) {
          paper(item, day: day)
          if item.pending && !item.queued {
            Button { session.approve(id); WKInterfaceDevice.current().play(.success); dismiss() } label: {
              Label(L10n.Watch.History.approve, systemImage: "checkmark.circle.fill")
            }
            .raisedAction()
            .handGestureShortcut(.primaryAction)
            if !item.transfer {
              Button { nav.path.append(QuickStep.approveCategory(id)) } label: {
                Label(L10n.Watch.History.approveAs, systemImage: "folder").font(Look.title(.footnote)).frame(maxWidth: .infinity, minHeight: 40)
              }
              .buttonStyle(RaisedStyle(face: Tone.card, under: Tone.edge, shape: Capsule(), depth: .zero))
            }
          }
          if let lat = item.lat, let lon = item.lon {
            let at = CLLocationCoordinate2D(latitude: lat, longitude: lon)
            Map(initialPosition: .camera(MapCamera(centerCoordinate: at, distance: 800)), interactionModes: []) {
              Marker(item.place ?? "", systemImage: item.icon, coordinate: at).tint(item.color.map(Color.hex) ?? .gray)
            }
            .frame(height: 100)
            .clipShape(RoundedRectangle(cornerRadius: Look.radius, style: .continuous))
            .accessibilityHidden(true)
          }
        }
        .padding(.horizontal, 4)
      }
      .navigationTitle(Text(verbatim: ""))
    } else {
      Color.clear.onAppear { dismiss() }
    }
  }

  @ViewBuilder private func paper(_ item: WatchSession.HistoryItem, day: String) -> some View {
    VStack(spacing: 8) {
      VStack(spacing: 3) {
        if item.transfer {
          CategoryIconView(symbol: "arrow.left.arrow.right", hex: nil, size: 30)
        } else {
          CategoryIconView(symbol: item.icon, hex: item.color, size: 30)
        }
        Text(item.title).font(Look.title(.footnote)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        Text([day, item.time].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
        if item.pending {
          Label(L10n.Watch.History.pendingLabel, systemImage: "hourglass").font(.caption2.weight(.semibold)).foregroundStyle(Tone.orange)
        }
      }
      .frame(maxWidth: .infinity)
      DashedLine()
      VStack(spacing: 4) {
        if !item.transfer && !item.path.isEmpty { ReceiptLine(label: L10n.Watch.History.category, value: item.path) }
        if !item.account.isEmpty { ReceiptLine(label: L10n.Watch.History.account, value: item.account) }
        if !item.tags.isEmpty { ReceiptLine(label: L10n.Watch.History.tags, value: item.tags.map(\.name).joined(separator: ", ")) }
        if let o = item.original { ReceiptLine(label: L10n.Watch.History.original, value: o) }
        if let n = item.note, n != item.title { ReceiptLine(label: L10n.Watch.History.note, value: n) }
        if let b = item.bankNote, b != item.title { ReceiptLine(label: L10n.Watch.History.bankNote, value: b) }
        if let p = item.place { ReceiptLine(label: L10n.Watch.History.place, value: p) }
        if item.transfer { Text(L10n.Watch.History.transferOnPhone).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
      }
      DashedLine()
      HStack(alignment: .firstTextBaseline) {
        Text(L10n.Watch.History.total.uppercased()).font(.system(size: 10, weight: .bold, design: .rounded)).tracking(0.4).foregroundStyle(.secondary)
        Spacer(minLength: 4)
        Text(item.amount).font(Look.number(.title3))
          .foregroundStyle(item.transfer ? Color.secondary : item.income ? Tone.green : Color.primary)
          .lineLimit(1).minimumScaleFactor(0.5)
      }
      .accessibilityElement(children: .combine)
    }
    .padding(.horizontal, 10).padding(.top, 12).padding(.bottom, 16)
    .background(ReceiptShape().fill(Tone.card))
  }
}

struct StatusPage: View {
  @EnvironmentObject var session: WatchSession

  var updatedAt: String {
    guard let d = KPFormat.parseIso(session.state.generated_at) else { return L10n.Watch.Status.never }
    let t = KPFormat.timePrinter.string(from: d)
    return Calendar.current.isDateInToday(d) ? t : KPFormat.dayLabel(String(session.state.generated_at.prefix(10))) + " " + t
  }

  var body: some View {
    VStack(spacing: 12) {
      Spacer(minLength: 0)
      Button { session.refresh(force: true) } label: {
        ZStack {
          Image(systemName: "arrow.triangle.2.circlepath").font(.system(size: 24, weight: .bold)).opacity(session.loading ? 0 : 1)
          if session.loading { ProgressView().tint(Tone.onTint) }
        }
        .foregroundStyle(Tone.onTint)
      }
      .buttonStyle(RaisedStyle(face: Tone.tint, under: Tone.deep, shape: Circle(), depth: CGSize(width: 2, height: 3)))
      .frame(width: 64, height: 64)
      .disabled(session.loading)
      .animation(.easeOut(duration: 0.15), value: session.loading)
      .accessibilityLabel(session.loading ? L10n.Watch.Status.refreshing : L10n.Watch.Status.refresh)
      .accessibilityHint(L10n.Watch.Status.refreshHint)

      VStack(alignment: .leading, spacing: 6) {
        line(session.reachable ? "iphone" : "iphone.slash", session.reachable ? Tone.green : Tone.orange,
             session.reachable ? L10n.Watch.Status.connected : L10n.Watch.Status.unreachable)
        line("clock", .secondary, updatedAt)
        if !session.queued.isEmpty { line("tray.full", Tone.orange, L10n.Watch.Status.waiting(count: session.queued.count)) }
        if let w = session.lastWrite, !w.ok { line("xmark.octagon", Tone.red, w.text) }
      }
      .padding(.horizontal, 12).padding(.vertical, 10)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(RoundedRectangle(cornerRadius: Look.radius, style: .continuous).fill(Tone.card))
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 8)
    .modifier(PageBar())
  }

  private func line(_ icon: String, _ tint: Color, _ text: String) -> some View {
    HStack(spacing: 8) {
      Image(systemName: icon).font(.footnote.weight(.semibold)).foregroundStyle(tint).frame(width: 18)
      Text(text).font(Look.title(.footnote)).lineLimit(2).minimumScaleFactor(0.8)
    }
    .accessibilityElement(children: .combine)
  }
}

struct BudgetsPage: View {
  @EnvironmentObject var session: WatchSession
  var snapshot: KPSnapshot? { session.state.snapshot }

  var body: some View {
    List {
      if let t = snapshot?.trip {
        Section {
          BudgetRow(symbol: t.symbol, color: t.isEvent ? .pink : Tone.tint, name: t.name,
                    amount: t.limited ? L10n.Budget.left(amount: Tone.secret(KPFormat.money(t.remaining, t.currency, decimals: 0))) : L10n.Budget.spent(amount: Tone.secret(KPFormat.money(t.spent, t.currency, decimals: 0))),
                    detail: t.allowance.map { "\(t.dayLabel) · " + L10n.Budget.perDay(amount: Tone.secret(KPFormat.money(max(0, $0), t.currency, decimals: 0))) } ?? t.dayLabel,
                    ratio: t.limited ? t.ratio : nil, over: t.limited && t.remaining < 0)
            .cardRow()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(!t.limited
              ? (t.isEvent
                ? L10n.Watch.Budgets.eventSpentA11y(name: t.name, amount: KPFormat.money(t.spent, t.currency, decimals: 0), day: t.dayLabel)
                : L10n.Watch.Budgets.travelSpentA11y(name: t.name, amount: KPFormat.money(t.spent, t.currency, decimals: 0), day: t.dayLabel))
              : t.isEvent
              ? L10n.Watch.Budgets.eventA11y(name: t.name, amount: KPFormat.money(t.remaining, t.currency, decimals: 0), day: t.dayLabel)
              : L10n.Watch.Budgets.travelA11y(name: t.name, amount: KPFormat.money(t.remaining, t.currency, decimals: 0), day: t.dayLabel))
        } header: { SectionLabel(text: t.isEvent ? L10n.Watch.Budgets.event : L10n.Watch.Budgets.travel) }
      }
      if let s = snapshot, !s.budgets.isEmpty {
        Section {
          ForEach(s.budgets) { b in
            let look = icon(b.category_id)
            BudgetRow(symbol: look.symbol, color: look.color, name: b.name,
                      amount: L10n.Budget.left(amount: Tone.secret(KPFormat.money(b.remaining, b.currency, decimals: 0))),
                      detail: nil, ratio: b.ratio, over: b.remaining < 0)
              .cardRow()
              .accessibilityElement(children: .ignore)
              .accessibilityLabel(L10n.Watch.Budgets.budgetA11y(name: b.name, amount: KPFormat.money(b.remaining, b.currency, decimals: 0)))
          }
        } header: { SectionLabel(text: s.month) }
      } else if snapshot?.trip == nil {
        Text(session.hasData ? L10n.Watch.Budgets.empty : L10n.Watch.syncOnce).font(.footnote).foregroundStyle(.secondary).plainRow()
      }
    }
    .modifier(PageBar())
  }

  private func icon(_ id: String?) -> (symbol: String, color: Color) {
    if let id, let i = snapshot?.category_icons?[id] { return (i.icon, .hex(i.color)) }
    if let id, let c = session.state.categories.first(where: { $0.id == id }), let ic = c.icon { return (ic, c.color.map(Color.hex) ?? Tone.tint) }
    return ("chart.pie.fill", Tone.tint)
  }
}

struct HistoryRow: View, Equatable {
  let item: WatchSession.HistoryItem

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      if item.transfer {
        CategoryIconView(symbol: "arrow.left.arrow.right", hex: nil, size: 28)
      } else {
        CategoryIconView(symbol: item.icon, hex: item.color, size: 28)
      }
      VStack(alignment: .leading, spacing: 2) {
        Text(item.title).font(Look.title(.footnote)).fixedSize(horizontal: false, vertical: true)
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(item.amount).font(Look.number(.footnote)).lineLimit(1).minimumScaleFactor(0.7)
            .foregroundStyle(item.transfer ? Color.secondary : item.income ? Tone.green : Color.primary)
          Spacer(minLength: 4)
          if item.queued { Image(systemName: "clock").font(.caption2).foregroundStyle(Tone.orange) }
          if item.pending { Image(systemName: "hourglass").font(.caption2).foregroundStyle(Tone.orange) }
          if !item.time.isEmpty { Text(item.time).font(.caption2).foregroundStyle(.secondary).monospacedDigit() }
        }
        Text(item.path).font(.caption2).foregroundStyle(item.queued ? Tone.orange : .secondary).fixedSize(horizontal: false, vertical: true)
        if !item.tags.isEmpty { TagPills(tags: item.tags) }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(item.accessibility)
  }
}

struct TagPills: View {
  let tags: [WatchSession.TagChip]
  var body: some View {
    HStack(spacing: 3) {
      ForEach(tags) { t in
        let color = Color.hex(KPTagColor.hex(t.name, t.color))
        Text(t.name)
          .font(.system(size: 10, weight: .semibold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.6).allowsTightening(true)
          .padding(.horizontal, 6).padding(.vertical, 2)
          .background(color.opacity(0.22), in: Capsule())
          .foregroundStyle(color)
      }
    }
    .padding(.top, 1)
  }
}

struct AmountText: View {
  let text: String
  let decimals: Int
  let size: CGFloat
  let ready: Bool

  static func grouped(_ whole: String) -> String {
    let digits = Array(whole.isEmpty ? "0" : whole)
    var out = ""
    for (i, c) in digits.enumerated() {
      if i > 0 && (digits.count - i) % 3 == 0 { out += "\u{2009}" }
      out.append(c)
    }
    return out
  }

  var body: some View {
    let parts = text.split(separator: ".", omittingEmptySubsequences: false)
    let whole = Self.grouped(String(parts.first ?? ""))
    let typed = parts.count > 1 ? String(parts[1]) : nil
    let missing = typed.map { max(0, decimals - $0.count) } ?? 0
    let length = whole.count + (typed.map { 1 + $0.count + missing } ?? 0)
    let fit = size * min(1, 6.5 / CGFloat(max(length, 1)))
    let dim = (ready ? Tone.onTint : Color.primary).opacity(0.4)
    (Text(whole) + Text(typed == nil ? "" : ".") + Text(typed ?? "") + Text(String(repeating: "0", count: missing)).foregroundStyle(dim))
      .font(.system(size: fit, weight: .bold, design: .rounded)).monospacedDigit()
      .lineLimit(1).minimumScaleFactor(0.3)
  }
}
