import AppIntents
import CoreLocation
import UIKit
import WidgetKit

extension CLPlacemark {
  var kpPlaceName: String? {
    let named = (name != nil && name != thoroughfare) ? name : [thoroughfare, subThoroughfare].compactMap { $0 }.joined(separator: " ")
    return (named?.isEmpty == false ? named : nil) ?? subLocality ?? locality
  }
}

extension IntentDialog {
  static func text(_ s: String) -> IntentDialog { IntentDialog(.verbatim(s)) }
}

extension LocalizedStringResource {
  static func verbatim(_ s: String) -> LocalizedStringResource { LocalizedStringResource("\(s)", table: "KPVerbatim") }
}

enum KPKind: String, AppEnum {
  case expense, income
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "native.intents.kind.type"
  static var caseDisplayRepresentations: [KPKind: DisplayRepresentation] = [.expense: "native.intents.kind.expense", .income: "native.intents.kind.income"]
}

struct KPAccountEntity: AppEntity {
  let id: String
  let name: String
  let currency: String
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "native.intents.entity.account"
  static var defaultQuery = KPAccountQuery()
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", subtitle: "\(currency)") }
  init(_ a: KPWatchState.Account) { id = a.id; name = a.name; currency = a.currency }
}

struct KPAccountQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [KPAccountEntity] {
    KPStore.buildState().accounts.filter { identifiers.contains($0.id) }.map(KPAccountEntity.init)
  }
  func suggestedEntities() async throws -> [KPAccountEntity] { KPStore.buildState().accounts.map(KPAccountEntity.init) }
  func defaultResult() async -> KPAccountEntity? { KPStore.buildState().defaultAccount.map(KPAccountEntity.init) }
}

struct KPPaymentAccountEntity: AppEntity {
  let id: String
  let name: String
  let currency: String
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "native.intents.entity.account"
  static var defaultQuery = KPPaymentAccountQuery()
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", subtitle: "\(currency)") }
  init(_ a: KPWatchState.Account) { id = a.id; name = a.name; currency = a.currency }
}

struct KPPaymentAccountQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [KPPaymentAccountEntity] {
    KPStore.buildState().accounts.filter { identifiers.contains($0.id) }.map(KPPaymentAccountEntity.init)
  }
  func suggestedEntities() async throws -> [KPPaymentAccountEntity] { KPStore.buildState().accounts.map(KPPaymentAccountEntity.init) }
}

struct KPCategoryEntity: AppEntity {
  let id: String
  let name: String
  let folder: String?
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "native.intents.entity.category"
  static var defaultQuery = KPCategoryQuery()
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)", subtitle: "\(folder ?? (id == KPCategoryEntity.noneId ? "" : L10n.Intents.folder))")
  }
  static let noneId = "none"
  static var none: KPCategoryEntity { KPCategoryEntity(id: noneId, name: L10n.Intents.noCategory, folder: nil) }
  init(id: String, name: String, folder: String?) { self.id = id; self.name = name; self.folder = folder }
  init(_ c: KPWatchState.Category) { id = c.id; name = c.name; folder = c.parent_name }
  var categoryId: String? { id == KPCategoryEntity.noneId ? nil : id }
}

struct KPCategoryQuery: EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [KPCategoryEntity] {
    let cats = KPStore.categories().map(KPCategoryEntity.init) + [.none]
    return identifiers.compactMap { id in cats.first { $0.id == id } }
  }
  func entities(matching string: String) async throws -> [KPCategoryEntity] {
    let q = string.lowercased()
    return KPRank.categories(KPStore.categories(), kind: "expense").filter { $0.name.lowercased().contains(q) || ($0.parent_name?.lowercased().contains(q) ?? false) }.map(KPCategoryEntity.init)
  }
  func suggestedEntities() async throws -> [KPCategoryEntity] { KPRank.categories(KPStore.categories(), kind: "expense").map(KPCategoryEntity.init) }
}

struct KPCategoryOptions: DynamicOptionsProvider {
  @IntentParameterDependency<AddTransactionIntent>(\.$kind) var add
  func results() async throws -> [KPCategoryEntity] {
    KPRank.categories(KPStore.categories(), kind: add?.kind.rawValue ?? "expense").map(KPCategoryEntity.init) + [.none]
  }
}

struct KPTagEntity: AppEntity {
  let id: String
  let name: String
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "native.intents.entity.tag"
  static var defaultQuery = KPTagQuery()
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
  init(_ t: KPWatchState.Tag) { id = t.id; name = t.name }
  init(id: String, name: String) { self.id = id; self.name = name }
  static let doneId = "done"
  static var done: KPTagEntity { KPTagEntity(id: doneId, name: L10n.Intents.noMoreTags) }
}

struct KPTagQuery: EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [KPTagEntity] {
    KPStore.tags().tags.filter { identifiers.contains($0.id) }.map(KPTagEntity.init) + (identifiers.contains(KPTagEntity.doneId) ? [.done] : [])
  }
  func entities(matching string: String) async throws -> [KPTagEntity] {
    let q = string.lowercased()
    return KPStore.tags().tags.filter { $0.name.lowercased().contains(q) }.map(KPTagEntity.init)
  }
  func suggestedEntities() async throws -> [KPTagEntity] {
    let (tags, together) = KPStore.tags()
    return KPRank.tags(tags, category: nil, categories: [], together: together).map { KPTagEntity($0.tag) }
  }
}

struct KPTagOptions: DynamicOptionsProvider {
  @IntentParameterDependency<AddTransactionIntent>(\.$category) var add
  func results() async throws -> [KPTagEntity] {
    let (tags, together) = KPStore.tags()
    let cats = KPStore.categories()
    let cat = add.flatMap { $0.category.categoryId }.flatMap { id in cats.first { $0.id == id } }
    return KPRank.tags(tags, category: cat, categories: cats, together: together).map { KPTagEntity($0.tag) }
  }
}

struct AddTransactionIntent: AppIntent {
  static var title: LocalizedStringResource = "native.intents.add.title"
  static var description = IntentDescription("native.intents.add.description", categoryName: "native.intents.category.logging")
  static var openAppWhenRun = false

  @Parameter(title: "native.intents.param.amount", requestValueDialog: "native.intents.add.howMuch")
  var amount: Double

  @Parameter(title: "native.intents.param.type", default: .expense)
  var kind: KPKind

  @Parameter(title: "native.intents.param.category", optionsProvider: KPCategoryOptions())
  var category: KPCategoryEntity?

  @Parameter(title: "native.intents.param.tags", optionsProvider: KPTagOptions())
  var tags: [KPTagEntity]?

  @Parameter(title: "native.intents.param.account")
  var account: KPAccountEntity?

  @Parameter(title: "native.intents.param.note")
  var note: String?

  @Parameter(title: "native.intents.param.ask", default: true)
  var ask: Bool

  private func trimmed(_ s: String?) -> String? {
    let t = s?.trimmingCharacters(in: .whitespacesAndNewlines)
    return t?.isEmpty == false ? t : nil
  }

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$amount) \(\.$kind)") {
      \.$category
      \.$tags
      \.$account
      \.$note
      \.$ask
    }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    WatchBridge.shared.activate()
    let state = KPStore.buildState()
    guard let acc = account.flatMap({ a in state.accounts.first { $0.id == a.id } }) ?? state.defaultAccount else {
      return .result(dialog: .text(L10n.Intents.noAccounts))
    }
    guard amount > 0 else { throw $amount.needsValueError(.text(L10n.Intents.Add.howMuch)) }

    var chosen = category
    if chosen == nil && ask {
      let options = KPRank.categories(state.categories, kind: kind.rawValue).map(KPCategoryEntity.init) + [.none]
      if options.count > 1 { chosen = try await $category.requestDisambiguation(among: options, dialog: .text(L10n.Intents.whichCategory)) }
    }
    var history = KPStore.PayeeHistory.none
    if !ask, category == nil || tags == nil, let n = trimmed(note) {
      history = await KPStore.payeeHistory(payee: nil, note: n)
    }
    let cat = chosen != nil ? state.category(chosen?.categoryId) : state.category(history.categoryId)

    var chosenTags = tags ?? []
    if tags == nil && ask {
      var pool = KPRank.tags(state.tags, category: cat, categories: state.categories, together: state.together).map { KPTagEntity($0.tag) }
      while !pool.isEmpty {
        let pick = try await $tags.requestDisambiguation(among: [.done] + pool, dialog: .text(chosenTags.isEmpty ? L10n.Intents.anyTags : L10n.Intents.anotherTag))
        if pick.id == KPTagEntity.doneId { break }
        chosenTags.append(pick)
        pool.removeAll { $0.id == pick.id }
      }
    }
    if tags == nil, chosenTags.isEmpty { chosenTags = history.tagIds.compactMap { id in state.tags.first { $0.id == id } }.map(KPTagEntity.init) }

    let minor = KPFormat.minor(amount, acc.currency)
    let saved = await KPWrites.addTransaction(accountId: acc.id, amountMinor: kind == .expense ? -minor : minor, categoryId: cat?.id, tagIds: chosenTags.map(\.id),
                                              note: note, lat: history.lat, lon: history.lon, place: history.place, source: "siri")
    guard saved.ok else { return .result(dialog: .text(saved.error.map { L10n.Intents.saveFailedWhy(reason: $0) } ?? L10n.Intents.saveFailed)) }
    WidgetCenter.shared.reloadAllTimelines()
    NotificationCenter.default.post(name: KP.externalChange, object: nil)
    WatchBridge.shared.pushState()

    let money = KPFormat.money(amount, acc.currency)
    let toAccount = state.accounts.count > 1
    var said: String
    switch (cat, toAccount) {
    case (let c?, true): said = L10n.Intents.addedCategoryAccount(amount: money, category: c.name, account: acc.name)
    case (let c?, false): said = L10n.Intents.addedCategory(amount: money, category: c.name)
    case (nil, true): said = L10n.Intents.addedAccount(amount: money, account: acc.name)
    case (nil, false): said = L10n.Intents.added(amount: money)
    }
    if !chosenTags.isEmpty { said += " " + L10n.Intents.addedTags(tags: chosenTags.map { "#\($0.name)" }.joined(separator: " ")) }
    return .result(dialog: .text(said))
  }
}

struct ScanReceiptIntent: AppIntent {
  static var title: LocalizedStringResource = "native.intents.scan.title"
  static var description = IntentDescription("native.intents.scan.description", categoryName: "native.intents.category.logging")
  static var openAppWhenRun = false

  @Parameter(title: "native.intents.param.photo", supportedContentTypes: [.image])
  var photo: IntentFile

  @Parameter(title: "native.intents.param.account")
  var account: KPAccountEntity?

  static var parameterSummary: some ParameterSummary {
    Summary("Scan \(\.$photo)") { \.$account }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    WatchBridge.shared.activate()
    let state = KPStore.buildState()
    guard let acc = account.flatMap({ a in state.accounts.first { $0.id == a.id } }) ?? state.defaultAccount else {
      return .result(dialog: .text(L10n.Intents.noAccounts))
    }
    guard let image = UIImage(data: photo.data) else { return .result(dialog: .text(L10n.Intents.notAPhoto)) }
    let parse: KPReceipt.Parse
    do { parse = try await KPReceipt.analyze(image: image) } catch { return .result(dialog: .text(error.localizedDescription)) }
    guard parse.total > 0 else { return .result(dialog: .text(L10n.Intents.noTotal)) }
    guard let saved = await KPReceipt.save(parse, account: (acc.id, acc.currency)) else { return .result(dialog: .text(L10n.Intents.saveFailed)) }
    WidgetCenter.shared.reloadAllTimelines()
    NotificationCenter.default.post(name: KP.externalChange, object: nil)
    WatchBridge.shared.pushState()
    let money = KPFormat.money(KPFormat.major(saved.amountMinor, acc.currency), acc.currency)
    var parts = [parse.category_name.map { L10n.Intents.scanSavedCategory(amount: money, merchant: parse.merchant, category: $0) }
                 ?? L10n.Intents.scanSaved(amount: money, merchant: parse.merchant)]
    if saved.converted, let rc = parse.currency { parts.append(L10n.Intents.scanOriginal(amount: KPFormat.money(parse.total, rc))) }
    parts.append(L10n.Intents.scanPending)
    return .result(dialog: .text(parts.joined(separator: " ")))
  }
}

struct OpenLogIntent: AppIntent {
  static var title: LocalizedStringResource = "native.intents.open.title"
  static var description = IntentDescription("native.intents.open.description", categoryName: "native.intents.category.logging")
  static var openAppWhenRun = true
  @MainActor
  func perform() async throws -> some IntentResult {
    KPQuickLog.deliver(KP.url("log"))
    return .result()
  }
}

struct KPIntentError: Error, CustomLocalizedStringResourceConvertible {
  let message: String
  init(_ message: String) { self.message = message }
  var localizedStringResource: LocalizedStringResource { .verbatim(message) }
}

struct LogPaymentIntent: AppIntent {
  static var title: LocalizedStringResource = "native.intents.payment.title"
  static var description = IntentDescription("native.intents.payment.description", categoryName: "native.intents.category.logging")
  static var openAppWhenRun = false

  @Parameter(title: "native.intents.param.notification")
  var notification: String?

  @Parameter(title: "native.intents.param.title")
  var alertTitle: String?

  @Parameter(title: "native.intents.param.subtitle")
  var alertSubtitle: String?

  @Parameter(title: "native.intents.param.body")
  var alertBody: String?

  @Parameter(title: "native.intents.param.amount")
  var amount: Double?

  @Parameter(title: "native.intents.param.merchant")
  var merchant: String?

  @Parameter(title: "native.intents.param.card")
  var card: String?

  @Parameter(title: "native.intents.param.account")
  var chosenAccount: KPPaymentAccountEntity?

  @Parameter(title: "native.intents.param.location", description: "native.intents.param.locationHelp")
  var location: CLPlacemark?

  @Parameter(title: "native.intents.param.pending", default: true)
  var pending: Bool

  static var parameterSummary: some ParameterSummary {
    Summary("Log the payment in \(\.$notification)") {
      \.$alertTitle
      \.$alertSubtitle
      \.$alertBody
      \.$amount
      \.$merchant
      \.$card
      \.$chosenAccount
      \.$location
      \.$pending
    }
  }

  private var fix: CLLocationCoordinate2D? {
    guard let c = location?.location?.coordinate, CLLocationCoordinate2DIsValid(c), c.latitude != 0 || c.longitude != 0 else { return nil }
    return c
  }

  func perform() async throws -> some IntentResult {
    let incoming = UUID().uuidString
    KPIncoming.begin(incoming)
    KPWrites.signal(["op": "incoming", "state": "start", "token": incoming, "started": Date().timeIntervalSince1970 * 1000])
    defer {
      KPIncoming.end(incoming)
      KPWrites.signal(["op": "incoming", "state": "end", "token": incoming])
    }
    let outcome = trimmed(notification).map { KPPaymentText.read(notification: $0) }
      ?? KPPaymentText.read(title: alertTitle, subtitle: alertSubtitle, body: alertBody)
    let raw = trimmed(notification) ?? [alertTitle, alertSubtitle, alertBody].compactMap { trimmed($0) }.joined(separator: " · ")
    var parsed: KPPaymentText.Parse? = nil
    if case .payment(let p) = outcome { parsed = p }
    let value = amount.map(abs).flatMap { $0 > 0 ? $0 : nil } ?? parsed?.amount
    guard let value else {
      if case .unreadable = outcome {
        KPParseLog.record(.unreadable, text: raw, note: "money named, no amount read")
      } else {
        KPParseLog.record(.ignored, text: raw, note: "no amount, or money the bank is not charging")
      }
      return .result()
    }

    let (accounts, currentAccount) = KPStore.accountList()
    guard let acc = resolveAccount(accounts, current: currentAccount, parsed: parsed) else {
      KPParseLog.record(.failed, text: raw, parse: parsed, note: "no account to put it on")
      throw KPIntentError(L10n.Intents.Payment.noAccounts)
    }

    let shop = trimmed(merchant) ?? parsed?.merchant
    var paid = value, paidCurrency = parsed?.currency
    if amount == nil, parsed?.exchange == nil, let native = parsed?.amounts.first(where: { $0.currency == acc.currency }) {
      paid = native.value; paidCurrency = native.currency
    }
    var charged = paid, currencyNote: String? = nil, converted = false
    var enteredMinor: Int? = nil, enteredCurrency: String? = nil, usedRate: Double? = nil
    if let from = paidCurrency, from != acc.currency {
      converted = true
      enteredMinor = KPFormat.minor(paid, from) * (parsed?.income == true ? 1 : -1)
      enteredCurrency = from
      if let rate = KPStore.cachedRate(from: from, to: acc.currency) {
        charged = paid * rate
        usedRate = rate
      } else {
        charged = 0
        currencyNote = L10n.Intents.Payment.noRate(amount: KPFormat.money(paid, from))
      }
    }
    let minor = KPFormat.minor(charged, acc.currency)
    let income = parsed?.income ?? false

    let noteKey = shop == nil ? parsed?.text : nil
    let ctx = await KPStore.paymentContext(accountId: acc.id, amountMinor: income ? minor : -minor, payee: shop, note: noteKey, timeout: 1.5)
    let history = ctx.history
    var categoryId = history.categoryId
    var guessed = categoryId != nil && (!history.trusted || history.ambiguous)
    if categoryId == nil, let type = KPShops.type(shop, noteKey) {
      let refs = KPStore.categoryRefs().filter { $0.types.contains(type) }
      if let hit = refs.min(by: { ($0.types.count, -$0.uses) < ($1.types.count, -$1.uses) }) { categoryId = hit.id; guessed = true }
    }
    if categoryId == nil, let s = shop, let hit = LogPaymentIntent.matchCategory(s, KPStore.categoryRefs()) {
      categoryId = hit.id
      guessed = true
    }
    if categoryId == nil, let fix {
      categoryId = await KPStore.suggestCategoryNear(lat: fix.latitude, lon: fix.longitude, place: location?.kpPlaceName, timeout: 1.5)
      guessed = categoryId != nil
    }
    let lat = fix?.latitude ?? history.lat
    let lon = fix?.longitude ?? history.lon
    let place = (fix == nil ? nil : location?.kpPlaceName) ?? history.place
    var movedTown = false
    if let fix, let hlat = history.lat, let hlon = history.lon {
      movedTown = KPStore.distanceMeters(fix.latitude, fix.longitude, hlat, hlon) > KPStore.samePlaceRadiusM
    }
    let transferLike = parsed?.otherAccount != nil
    let known = history.trusted && !converted && !history.ambiguous && !movedTown && !transferLike

    if let twin = ctx.twin, KPPaymentText.sameMerchant(twin.payee, shop) {
      if twin.pending {
        _ = await KPWrites.fillIn(id: twin.id, payee: shop, place: place, categoryId: categoryId,
                                  tagIds: history.tagIds, lat: lat, lon: lon, confirm: known, timeout: 4)
        NotificationCenter.default.post(name: KP.externalChange, object: nil)
      }
      return .result()
    }

    var printedPlace: String? = nil
    if let town = parsed?.place { printedPlace = [shop, town].compactMap { $0 }.joined(separator: ", ") }
    let bankNote = [parsed?.reference, printedPlace, shop == nil ? parsed?.text : nil, currencyNote].compactMap { $0 }.joined(separator: " · ")
    var date: String? = nil
    if let p = parsed, let day = p.date, KPPaymentText.isPlausibleDay(day) { date = "\(day)T\(p.time ?? "12:00:00")\(KPStore.isoNow().suffix(6))" }
    let rowId = UUID().uuidString.lowercased()
    let bank = KPBankRef(own: parsed?.ownAccount, other: parsed?.otherAccount,
                         balanceMinor: parsed?.balance.map { KPFormat.minor($0, parsed?.currency ?? acc.currency) },
                         fxMinor: parsed?.exchange.flatMap { m in m.currency.map { KPFormat.minor(m.value, $0) } },
                         fxCurrency: parsed?.exchange?.currency)
    let saved = await KPWrites.addTransaction(id: rowId, incoming: incoming, accountId: acc.id, amountMinor: income ? minor : -minor, categoryId: categoryId, tagIds: history.tagIds,
                                              note: nil, payee: shop, lat: lat, lon: lon,
                                              place: place, pending: pending && !known, date: date,
                                              source: guessed ? "shortcut-guess" : "shortcut",
                                              enteredMinor: enteredMinor, enteredCurrency: enteredCurrency, rate: usedRate, bank: bank,
                                              bankNote: bankNote.isEmpty ? nil : bankNote, timeout: 4)
    guard saved.ok else {
      KPParseLog.record(.failed, text: raw, parse: parsed, account: acc.name, note: saved.error ?? "the app refused the write")
      throw KPIntentError(saved.error.map { L10n.Intents.Payment.saveFailedWhy(reason: $0) } ?? L10n.Intents.Payment.saveFailed)
    }

    if KPStore.meta("shortcut_notify") != "0", saved.reply["duplicate"] as? Bool != true {
      let moved = saved.reply["moved"] as? [String: Any]
      let shownCurrency = moved?["currency"] as? String ?? acc.currency
      let shownMinor = (moved?["amount_minor"] as? NSNumber)?.intValue ?? minor
      let accountName = moved?["account"] as? String ?? acc.name
      let money = KPFormat.money(abs(KPFormat.major(shownMinor, shownCurrency)), shownCurrency)
      let held = pending && !known
      let title: String, body: String, link: String
      var attention = held || guessed
      if let transfer = saved.reply["transfer"] as? [String: Any], let tid = transfer["id"] as? String {
        let from = transfer["from"] as? String ?? "", to = transfer["to"] as? String ?? ""
        let route = from.isEmpty || to.isEmpty ? accountName : "\(from) → \(to)"
        title = L10n.Notify.transfer
        body = "\(money) · \(route)\n" + (transfer["kind"] as? String == "inferred" ? L10n.Notify.transferInferred : L10n.Notify.transferPaired)
        link = "transfer/\(tid)"
        attention = true
      } else {
        let name = categoryId.flatMap { id in KPStore.categories().first { $0.id == id }?.name }
        let verdict: String
        if transferLike { verdict = L10n.Notify.transferWaiting }
        else if let name { verdict = guessed ? L10n.Notify.guess(category: name) : held ? L10n.Notify.check(category: name) : L10n.Notify.filed(category: name) }
        else { verdict = L10n.Notify.unknown; attention = true }
        if transferLike { attention = true }
        title = shop ?? (income ? L10n.Notify.received : L10n.Notify.logged)
        body = "\(money) · \(accountName)\n\(verdict)"
        link = "transaction/\(rowId)"
      }
      await KPNotify.payment(id: rowId, link: link, title: title, body: body, line: "\(title) · \(income ? "+" : "−")\(money)", attention: attention,
                             badge: saved.reply["pending"] as? Int ?? KPStore.pendingCount())
    } else if let count = saved.reply["pending"] as? Int ?? KPStore.pendingCount() {
      await KPNotify.badge(count)
    }
    if let count = saved.reply["pending"] as? Int ?? KPStore.pendingCount() {
      await KPNotify.pendingEvenings(count: count, time: KPStore.meta("pending_reminder"))
    }
    WidgetCenter.shared.reloadAllTimelines()
    NotificationCenter.default.post(name: KP.externalChange, object: nil)
    Task.detached(priority: .utility) { WatchBridge.shared.pushState() }
    return .result()
  }

  private func trimmed(_ s: String?) -> String? {
    let t = s?.trimmingCharacters(in: .whitespacesAndNewlines)
    return t?.isEmpty == false ? t : nil
  }

  private func resolveAccount(_ accounts: [KPWatchState.Account], current: String, parsed: KPPaymentText.Parse?) -> KPWatchState.Account? {
    if let a = chosenAccount.flatMap({ a in accounts.first { $0.id == a.id } }) { return a }
    let named = parsed?.exchange != nil ? [parsed?.currency].compactMap { $0 }
      : ([parsed?.currency] + (parsed?.amounts.map(\.currency) ?? [])).compactMap { $0 }
    let held = accounts.filter { named.contains($0.currency) }
    let fits = { (a: KPWatchState.Account) in held.isEmpty || held.contains { $0.id == a.id } }
    if let own = parsed?.ownAccount, let hit = LogPaymentIntent.matchNumber(own, accounts), fits(hit) { return hit }
    if let hit = LogPaymentIntent.matchCard(trimmed(card) ?? parsed?.card, accounts), fits(hit) { return hit }
    if !held.isEmpty, Set(held.map(\.currency)).count == 1 {
      if let d = KPStore.defaultAccount(accounts, current: current), held.contains(where: { $0.id == d.id }) { return d }
      return held[0]
    }
    return KPStore.defaultAccount(accounts, current: current)
  }

  static func matchCategory(_ merchant: String, _ refs: [KPCategoryRef]) -> KPCategoryRef? {
    let haystack = merchant.lowercased()
    guard !haystack.isEmpty else { return nil }
    var best: (ref: KPCategoryRef, length: Int)?
    for ref in refs {
      let words = ([ref.name] + (ref.description.map { [$0] } ?? []))
        .flatMap { $0.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }) }
        .map(String.init).filter { $0.count >= 4 }
      guard let hit = words.filter({ haystack.contains($0) }).max(by: { $0.count < $1.count }) else { continue }
      if best == nil || hit.count > best!.length || (hit.count == best!.length && ref.uses > best!.ref.uses) { best = (ref, hit.count) }
    }
    return best?.ref
  }

  static func matchNumber(_ digits: String, _ accounts: [KPWatchState.Account]) -> KPWatchState.Account? {
    let hits = accounts.filter { ($0.numbers ?? []).contains(digits) }
    return hits.count == 1 ? hits[0] : nil
  }

  static func matchCard(_ hint: String?, _ accounts: [KPWatchState.Account]) -> KPWatchState.Account? {
    let name = (hint ?? "").lowercased()
    guard !name.isEmpty else { return nil }
    if let hit = accounts.first(where: { $0.name.lowercased().contains(name) || name.contains($0.name.lowercased()) }) { return hit }
    let last4 = String(name.filter(\.isNumber).suffix(4))
    guard last4.count == 4 else { return nil }
    return accounts.first { $0.name.filter(\.isNumber).hasSuffix(last4) }
  }
}

struct KopiykaShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: AddTransactionIntent(),
                phrases: ["Add expense in \(.applicationName)", "Log expense in \(.applicationName)", "Add a transaction in \(.applicationName)"],
                shortTitle: "native.intents.shortcut.addExpense", systemImageName: "plus.circle")
    AppShortcut(intent: OpenLogIntent(), phrases: ["New expense in \(.applicationName)", "Open \(.applicationName) expense"], shortTitle: "native.intents.shortcut.expenseInApp", systemImageName: "square.and.pencil")
    AppShortcut(intent: ScanReceiptIntent(), phrases: ["Scan receipt in \(.applicationName)", "Scan a receipt with \(.applicationName)"], shortTitle: "native.intents.shortcut.scanReceipt", systemImageName: "doc.text.viewfinder")
    AppShortcut(intent: LogPaymentIntent(), phrases: ["Log a payment in \(.applicationName)", "Log card payment in \(.applicationName)"], shortTitle: "native.intents.shortcut.logPayment", systemImageName: "creditcard")
  }
}
