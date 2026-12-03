import Foundation
import SQLite3

/// Shared constants and helpers for every Swift target. The phone app writes the
/// SQLite database and a JSON snapshot into the App Group container; extensions
/// read them directly, so widgets and intents work with the app closed.
///
/// This file is the single source of truth: `targets/*/KPShared.swift` are symlinks to it.
enum KP {
  static let appGroup = "group.dev.kopiyka"
  static let dbName = "kopiyka.db"
  static let snapshotName = "widget-snapshot.json"
  static let stateName = "watch-state.json"
  static let scheme = "kopiyka"

  static var container: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
  }
  static var dbURL: URL? { container?.appendingPathComponent(dbName) }
  static var snapshotURL: URL? { container?.appendingPathComponent(snapshotName) }
  static var stateURL: URL? { container?.appendingPathComponent(stateName) }

  static func url(_ path: String) -> URL { URL(string: "\(scheme)://\(path)")! }

  /// Posted in the phone process after an intent or the watch wrote to the database,
  /// so the JS store refreshes.
  static let externalChange = Notification.Name("KPExternalChange")
}

// MARK: - Snapshot (written by the app after every change)

struct KPSnapshot: Codable {
  struct Account: Codable, Identifiable { let id: String; let name: String; let currency: String; let balance: Double }
  struct NetWorth: Codable { let currency: String; let amount: Double }
  struct Budget: Codable, Identifiable {
    let category_id: String?; let name: String; let currency: String; let limit: Double; let spent: Double
    var id: String { (category_id ?? "all") + currency }
    var remaining: Double { limit - spent }
    var ratio: Double { limit > 0 ? min(1, spent / limit) : 0 }
  }
  struct Icon: Codable { let icon: String; let color: String }
  /// Travel mode: the running trip or event (a one-off budget for a tag). Absent in older snapshots or when off.
  struct Trip: Codable {
    let budget_id: String; let tag_id: String; let name: String; let currency: String; let limit: Double; let spent: Double
    /// "trip" or "event" (core `tripKind`); absent in snapshots written before events, which were all trips.
    var kind: String?
    var isEvent: Bool { kind == "event" }
    /// The same icons the app draws (lib/travel.ts `tripLook`).
    var symbol: String { isEvent ? "party.popper.fill" : "airplane" }
    let day: Int; let days: Int; let days_left: Int; let allowance: Double?
    var remaining: Double { limit - spent }
    var ratio: Double { limit > 0 ? min(1, spent / limit) : 0 }
    /// False for a trip with no budget (core `tripLimited`): it only counts what was spent, so it is
    /// drawn as a total with no bar and no "left".
    var limited: Bool { limit > 0 }
    var dayLabel: String { days_left > 0 ? L10n.Budget.dayOf(day: String(day), days: String(days)) : L10n.Budget.day(day: String(day)) }
    /// The trip drawn like a budget row (widgets and complications reuse the budget views).
    var asBudget: Budget { .init(category_id: "trip:" + budget_id, name: name, currency: currency, limit: limit, spent: spent) }
  }
  let generated_at: String
  let accounts: [Account]
  let net_worth: [NetWorth]
  let budgets: [Budget]
  let month: String
  /// category id → SF Symbol + hex colour, resolved by the app's `iconFor` (may be absent in older snapshots).
  var category_icons: [String: Icon]?
  var trip: Trip?
  /// What a one-line budget surface should show: the trip while travelling, else the first budget.
  /// What a Lock Screen widget shows: the trip while one runs — unless it has no limit, since there is
  /// nothing "left" of it to show — else the first budget.
  var featured: Budget? { (trip?.limited == true ? trip?.asBudget : nil) ?? budgets.first }

  /// Computed, not stored: its names are in the app's language at the moment it is drawn.
  static var placeholder: KPSnapshot {
    let month = DateFormatter()
    month.locale = KPL.locale
    month.setLocalizedDateFormatFromTemplate("LLLL yyyy")
    return KPSnapshot(
      generated_at: "", accounts: [.init(id: "a", name: L10n.Sample.account, currency: "PLN", balance: 3295.77), .init(id: "b", name: "Euro", currency: "EUR", balance: 2000)],
      net_worth: [.init(currency: "PLN", amount: 3295.77), .init(currency: "EUR", amount: 2000)],
      budgets: [.init(category_id: "1", name: L10n.Sample.food, currency: "PLN", limit: 2500, spent: 1610), .init(category_id: "2", name: L10n.Sample.fun, currency: "PLN", limit: 800, spent: 720)],
      month: month.string(from: Date()).capitalized(with: KPL.locale), category_icons: nil, trip: nil)
  }

  static func load() -> KPSnapshot? {
    guard let url = KP.snapshotURL, let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(KPSnapshot.self, from: data)
  }
}

// MARK: - Watch state (phone → watch, one JSON blob; also what intents read)

/// Everything the watch needs to log and browse offline. Built on the phone from
/// SQLite (`KPStore.buildState`), sent through WatchConnectivity as the application
/// context (last value wins) and cached in the watch's App Group.
struct KPWatchState: Codable {
  struct Account: Codable, Identifiable, Hashable {
    let id: String; let name: String; let currency: String; let balance: Double
    /// The last four digits a bank prints for this account (`accounts.numbers`, DATA.md rule 18).
    /// Absent from a state file written before 1.0.4.
    var numbers: [String]? = nil
  }
  struct Category: Codable, Identifiable, Hashable {
    let id: String; let name: String; let parent_id: String?; let parent_name: String?; let kind: String; let icon: String?; let color: String?
    /// Transactions in the last 180 days, the app's picker ordering key.
    let uses: Int
    /// The user's own hint ("groceries, bakery"), what the receipt reader matches merchants against.
    var description: String? = nil
    /// Retired in the app: still named on the history rows that carry it, never offered for
    /// anything new (`KPRank.categories`). Absent in a state file written before archiving existed.
    var archived: Bool? = nil
    /// What kinds of thing it is (core `categoryTypes`), what a well-known shop is matched to
    /// (KPShops). Absent in a state file written before category types existed.
    var types: [String]? = nil
  }
  /// The home the app knows (meta `home_lat`/`home_lon`); no category is suggested near it.
  struct Home: Codable, Hashable { let lat: Double; let lon: Double }
  struct Tag: Codable, Identifiable, Hashable {
    let id: String; let name: String; let color: String?; let category_ids: [String]; let uses: Int
    /// Retired: shown on the transactions that already carry it, never offered for a new one.
    var archived: Bool? = nil
  }
  struct Tx: Codable, Identifiable, Hashable {
    let id: String; let date: String; let title: String; let sub: String; let amount: Double; let currency: String
    let account_id: String; let category_id: String?; let tag_ids: [String]; let pending: Bool; let transfer: Bool
    /// For the watch's entry page; absent in older state files and on a row the watch just wrote.
    var note: String? = nil; var bank_note: String? = nil; var place: String? = nil; var lat: Double? = nil; var lon: Double? = nil
    var entered_amount: Double? = nil; var entered_currency: String? = nil
    /// Pending only: how this shop was filed before, most used first (core `payeeOptions`).
    var options: [Option]? = nil
    struct Option: Codable, Hashable { let category_id: String; let tag_ids: [String] }
    var day: String { String(date.prefix(10)) }
    var time: String { date.count >= 16 ? String(date[date.index(date.startIndex, offsetBy: 11)..<date.index(date.startIndex, offsetBy: 16)]) : "" }
  }
  var generated_at: String
  var current_account: String
  var accounts: [Account]
  var categories: [Category]
  var tags: [Tag]
  /// category_id → tag_id → number of transactions in that exact category carrying the tag.
  var together: [String: [String: Int]]
  var history: [Tx]
  var snapshot: KPSnapshot?
  /// The app's "Remember location" setting (meta `location_enabled`); the watch attaches a fix only when on.
  var location_enabled: Bool?
  /// Everything below is written by JS from wave 2 on and absent in older files — hence optional.
  var home: Home? = nil
  /// Whether the Shortcut automation may say it logged a payment (meta `shortcut_notify`).
  /// Absent means an older state file, and the preference is on unless turned off — so nil reads as on.
  var shortcut_notify: Bool? = nil
  /// The evening reminder about the Pending queue (meta `pending_reminder`): "HH:MM" or "off".
  /// Absent in an older state file, and then it is the default, on at 22:00.
  var pending_reminder: String? = nil
  /// Newest cached exchange rate per "BASE>QUOTE" pair; the inverse is derived when only one side is stored.
  var rates: [String: Double]? = nil
  /// The app's language ("uk"), so the watch and its complication speak it too (`KPL.store` on arrival).
  /// Absent in an older state file, and then the watch keeps whatever it last heard.
  var language: String? = nil
  /// The app's colour theme, dark side, as hex roles (core `themeColors`). Absent in an older state
  /// file, and then the watch draws in the default (Graphite).
  var palette: Palette? = nil
  /// Private mode (`hide_income`): totals, budgets and balances are drawn as dots. Absent means off.
  var private_mode: Bool? = nil
  struct Palette: Codable, Hashable {
    let tint: String; let onTint: String; let card: String; let deep: String; let edge: String; let line: String
    let red: String; let green: String; let orange: String
    /// Graphite's dark side, what the app is in until someone picks another theme.
    static let standard = Palette(tint: "#E6E3DA", onTint: "#141413", card: "#1F1F1E", deep: "#6C6B67", edge: "#595855", line: "#41413E",
                                  red: "#FF7869", green: "#30D158", orange: "#FF9F0A")
  }

  static let empty = KPWatchState(generated_at: "", current_account: "", accounts: [], categories: [], tags: [], together: [:], history: [], snapshot: nil, location_enabled: false)

  static func load() -> KPWatchState? {
    guard let url = KP.stateURL, let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(KPWatchState.self, from: data)
  }
  func save() {
    guard let url = KP.stateURL, let data = try? JSONEncoder().encode(self) else { return }
    try? data.write(to: url, options: .atomic)
    if let s = snapshot, let su = KP.snapshotURL, let sd = try? JSONEncoder().encode(s) { try? sd.write(to: su, options: .atomic) }
  }
  func json() -> String { (try? JSONEncoder().encode(self)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}" }

  /// What the watch is sent: the same state without what only the phone's intents read — receipt
  /// keywords (every language's, for an untouched preset), exchange rates, account numbers, home,
  /// the automation's notify setting. Less to send, and less for the watch to decode at launch.
  func forWatch() -> KPWatchState {
    var s = self
    s.categories = categories.map { c in
      KPWatchState.Category(id: c.id, name: c.name, parent_id: c.parent_id, parent_name: c.parent_name, kind: c.kind, icon: c.icon, color: c.color,
                            uses: c.uses, description: nil, archived: c.archived)
    }
    s.accounts = accounts.map { a in var a = a; a.numbers = nil; return a }
    s.home = nil; s.shortcut_notify = nil; s.pending_reminder = nil; s.rates = nil
    // WatchConnectivity refuses a context or a reply over 64 KB, and a refused reply reads on the watch
    // as a write that failed. Long notes are shortened first, then the oldest settled rows go;
    // pending ones stay, they are what the watch is for (2026-12-03).
    func size(_ s: KPWatchState) -> Int { (try? JSONEncoder().encode(s))?.count ?? 0 }
    let limit = 60_000
    if size(s) > limit {
      s.history = s.history.map { t in
        var t = t
        t.note = t.note.map { String($0.prefix(80)) }; t.bank_note = t.bank_note.map { String($0.prefix(80)) }
        return t
      }
    }
    while size(s) > limit, let i = s.history.lastIndex(where: { !$0.pending }) { s.history.remove(at: i) }
    return s
  }
  static func from(json: String) -> KPWatchState? { json.data(using: .utf8).flatMap { try? JSONDecoder().decode(KPWatchState.self, from: $0) } }

  var defaultAccount: Account? { accounts.first { $0.id == current_account } ?? accounts.first }
  func category(_ id: String?) -> Category? { id.flatMap { i in categories.first { $0.id == i } } }
}

/// A tag's colour when it has none of its own: one stable hue per name, so a row of tags is not a
/// row of identical chips. Mirrors core `tagColor` (packages/core/src/icons.ts) exactly — same FNV
/// hash over the UTF-16 of the trimmed, lower-cased, NFC name and the same palette — because the
/// same tag has to look the same on the watch as it does on the phone.
enum KPTagColor {
  static let palette = ["#0A84FF", "#34C759", "#FF9F0A", "#FF375F", "#BF5AF2", "#64D2FF", "#FFD60A", "#5E5CE6", "#FF2D55", "#30D158", "#FF9500", "#AF52DE"]

  static func hex(_ name: String, _ explicit: String?) -> String {
    if let e = explicit, !e.isEmpty { return e }
    let key = name.precomposedStringWithCanonicalMapping.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !key.isEmpty else { return palette[0] }
    var h: UInt32 = 2166136261
    for u in key.utf16 { h ^= UInt32(u); h = h &* 16777619 }
    h ^= h >> 15; h = h &* 2246822507; h ^= h >> 13
    return palette[Int(h % UInt32(palette.count))]
  }
}

// MARK: - Ranking (mirrors apps/mobile/src/app/pick/category.tsx and pick/tags.tsx)

enum KPRank {
  /// Categories of one kind, most used first, then by name. Same as the app's picker — folders
  /// included, which is to say: not offered at all. A folder is how the list is divided, never a
  /// place to file money (core `folderIds`), and an intent that offered one would file transactions
  /// where the app itself cannot. A top-level category with nothing inside it is not a folder.
  ///
  /// Archived categories are left out for the same reason, and so is everything inside an archived
  /// folder (core `archivedCategoryIds`): what the app will not offer, nothing here may offer either
  /// — an intent that filed a payment under a retired category would put it somewhere the app itself
  /// no longer shows. They stay in the state file, so history rows keep their names.
  static func categories(_ all: [KPWatchState.Category], kind: String) -> [KPWatchState.Category] {
    let wanted = kind == "income" ? "income" : "expense"
    let byId = Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0) })
    let folders = Set(all.compactMap(\.parent_id))
    func retired(_ c: KPWatchState.Category) -> Bool {
      if c.archived ?? false { return true }
      if let p = c.parent_id, byId[p]?.archived ?? false { return true }
      return false
    }
    return all
      .filter { c in !folders.contains(c.id) && !retired(c) && (c.kind == wanted || (c.parent_id.flatMap { byId[$0] }?.kind == wanted)) }
      .sorted { a, b in a.uses != b.uses ? a.uses > b.uses : a.name.localizedCompare(b.name) == .orderedAscending }
  }

  struct RankedTag: Identifiable, Hashable { let tag: KPWatchState.Tag; let rank: Int; let together: Int; var id: String { tag.id } }

  /// Tags for a category: assigned or used-together tags first (rank 0), unscoped tags next (rank 1);
  /// tags meant for other categories are hidden unless already selected.
  static func tags(_ all: [KPWatchState.Tag], category: KPWatchState.Category?, categories: [KPWatchState.Category], together: [String: [String: Int]], selected: Set<String> = []) -> [RankedTag] {
    let scope: Set<String> = [category?.id ?? "", category?.parent_id ?? ""]
    // Transactions of this category, its folder and its siblings (the app's query joins on the parent).
    var withCat: [String: Int] = [:]
    if let c = category {
      var ids: [String] = [c.id]
      if let p = c.parent_id { ids.append(p); ids += categories.filter { $0.parent_id == p }.map(\.id) }
      for id in Set(ids) { for (t, n) in together[id] ?? [:] { withCat[t, default: 0] += n } }
    }
    func rank(_ t: KPWatchState.Tag) -> Int {
      let ids = t.category_ids
      if !ids.isEmpty && !ids.contains(where: { scope.contains($0) }) { return 2 }
      return (!ids.isEmpty || withCat[t.id] != nil) ? 0 : 1
    }
    return all.map { RankedTag(tag: $0, rank: rank($0), together: withCat[$0.id] ?? 0) }
      // A retired tag is not offered, but one already ticked stays so it can be seen and taken off.
      .filter { ($0.rank < 2 && !($0.tag.archived ?? false)) || selected.contains($0.tag.id) }
      .sorted { a, b in
        if a.rank != b.rank { return a.rank < b.rank }
        if a.together != b.together { return a.together > b.together }
        if a.tag.uses != b.tag.uses { return a.tag.uses > b.tag.uses }
        return a.tag.name.localizedCompare(b.tag.name) == .orderedAscending
      }
  }
}

// MARK: - Money formatting

enum KPFormat {
  static func decimals(_ currency: String) -> Int {
    switch currency.uppercased() { case "JPY", "KRW": return 0; case "BHD", "KWD": return 3; default: return 2 }
  }
  /// The formatters that depend on the app's language (`KPL`), built once per language: a
  /// `NumberFormatter` costs more to create than to use, and the watch's history list formats every
  /// row on every render. One money formatter per fraction-digit count.
  private struct Localized {
    let language: String
    let money: [NumberFormatter]
    let day: DateFormatter
    let time: DateFormatter
    init(_ language: String) {
      self.language = language
      let locale = Locale(identifier: language)
      // The same separators as core `formatMinor`: a space between thousands, the language's own
      // decimal mark ("1 234.56" in English, "1 234,56" in Ukrainian), whatever the region.
      money = (0...3).map { d in
        let f = NumberFormatter()
        f.locale = locale
        f.numberStyle = .decimal
        f.minimumFractionDigits = d
        f.maximumFractionDigits = d
        f.groupingSeparator = " "
        f.decimalSeparator = locale.decimalSeparator ?? "."
        return f
      }
      // Dates keep the phone's region and 24-hour setting; only the words follow the language.
      let dates = KPL.locale(for: language)
      day = DateFormatter(); day.locale = dates; day.setLocalizedDateFormatFromTemplate("EEE d MMM")
      time = DateFormatter(); time.locale = dates; time.dateStyle = .none; time.timeStyle = .short
    }
  }
  private static var localizedCache: Localized?
  private static let localizedLock = NSLock()
  private static var localized: Localized {
    let language = KPL.language
    localizedLock.lock(); defer { localizedLock.unlock() }
    if let c = localizedCache, c.language == language { return c }
    let c = Localized(language)
    localizedCache = c
    return c
  }

  static func money(_ amount: Double, _ currency: String, decimals: Int? = nil) -> String {
    let d = max(0, min(3, decimals ?? Self.decimals(currency)))
    let body = localized.money[d].string(from: NSNumber(value: amount)) ?? "\(amount)"
    return "\(body) \(currency)"
  }
  static func compact(_ amount: Double) -> String {
    let a = abs(amount)
    let s: String
    if a >= 1_000_000 { s = String(format: "%.1fM", a / 1_000_000) }
    else if a >= 10_000 { s = String(format: "%.0fk", a / 1_000) }
    else if a >= 1_000 { s = String(format: "%.1fk", a / 1_000) }
    else { s = String(format: "%.0f", a) }
    return amount < 0 ? "−" + s : s
  }
  static func minor(_ amount: Double, _ currency: String) -> Int { Int((amount * pow(10, Double(decimals(currency)))).rounded()) }
  static func major(_ minor: Int, _ currency: String) -> Double { Double(minor) / pow(10, Double(decimals(currency))) }

  /// "Today", "Yesterday", else "Mon 7 Sep" for a yyyy-MM-dd day.
  static let dayParser: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"; return f }()
  /// Time of day ("14:05"), in the app's language.
  static var timePrinter: DateFormatter { localized.time }
  static let iso8601 = ISO8601DateFormatter()
  /// JS writes `generated_at` with milliseconds (`Date.toISOString()`), Swift without; ISO8601DateFormatter is strict about the difference.
  private static let iso8601Fractional: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
  static func parseIso(_ s: String) -> Date? { iso8601.date(from: s) ?? iso8601Fractional.date(from: s) }
  static func dayLabel(_ day: String) -> String {
    guard let d = dayParser.date(from: day) else { return day }
    if Calendar.current.isDateInToday(d) { return L10n.Common.today }
    if Calendar.current.isDateInYesterday(d) { return L10n.Common.yesterday }
    return localized.day.string(from: d)
  }
}

/// Category with folder name, description and usage: what the receipt reader chooses from.
struct KPCategoryRef {
  let id: String; let name: String; let parent: String?; let description: String?; let uses: Int
  /// Core `categoryTypes`: what a well-known shop is filed into (KPShops). Empty when nothing says.
  var types: [String] = []
  var path: String { parent.map { "\($0) › \(name)" } ?? name }
}

// MARK: - Who owns the database right now

/// The lock that decides whether Swift may open `kopiyka.db`.
///
/// It lives here because `KPStore` needs it and this file is compiled into every target; the other
/// half — forwarding writes and reads to the JS runtime — is in `native/KPWrites.swift`, which only
/// the app target has. In an extension process nothing ever claims the file (extensions are separate
/// processes, where POSIX locks work normally), so `isClaimed` stays false and reads go to SQLite.
enum KPWrites {
  /// Recursive: `perform` holds it across its `direct` closure, which re-enters through `withDirectAccess`.
  static let lock = NSRecursiveLock()
  /// True while the JS runtime owns the database (set by `claim`/`release` in the app process).
  nonisolated(unsafe) static var claimed = false

  static var isClaimed: Bool { lock.lock(); defer { lock.unlock() }; return claimed }

  /// The only way into the database: runs `body` with the lock held — so `claim()` waits for it —
  /// and refuses (nil, without running) while JS owns the file.
  static func withDirectAccess<T>(_ body: () -> T?) -> T? {
    lock.lock(); defer { lock.unlock() }
    guard !claimed else { return nil }
    return body()
  }
}

/// What a bank notification said about the accounts a payment moved between — `transactions.bank_ref`
/// (core transferPair.ts, DATA.md rule 18): the last four digits of this account and of the other
/// end, and the balance the bank printed afterwards, in the account's minor units.
struct KPBankRef {
  var own: String?
  var other: String?
  var balanceMinor: Int?
  /// The far side of a currency exchange, as the bank printed it: what the other leg moved, in its
  /// own currency's minor units. Lets the app write that leg at the bank's figure, not a cached rate.
  var fxMinor: Int? = nil
  var fxCurrency: String? = nil
  var isEmpty: Bool { own == nil && other == nil && fxMinor == nil }
  /// The column's JSON, or nil when there is no account number to carry.
  var json: String? {
    guard !isEmpty else { return nil }
    var o: [String: Any] = [:]
    if let own { o["own"] = own }
    if let other { o["other"] = other }
    if let balanceMinor { o["balance"] = balanceMinor }
    if let fxMinor, let fxCurrency { o["fx"] = ["minor": fxMinor, "currency": fxCurrency] }
    return (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) }
  }
}

// MARK: - Direct SQLite access (intents and the watch bridge; the app may be closed)

/// Mirrors `createTransaction` + `sync_outbox` from the core package.
/// Keep column lists in sync with packages/core/src/schema.ts and repo.ts.
enum KPStore {
  struct AccountRef { let id: String; let name: String; let currency: String; var numbers: [String] = [] }
  struct CategoryRef { let id: String; let name: String; let parentName: String? }

  /// The single door to SQLite from Swift. Opens a connection, runs `body`, closes it — all with the
  /// KPWrites lock held, so `claim()` (JS about to open the file) waits for it — and returns nil
  /// *without opening anything* while JS owns the database.
  ///
  /// There is deliberately no read-only variant. Two SQLite copies live in this process (expo-sqlite's
  /// and the system one this file links) and cannot see each other's locks; a read-only handle opening
  /// a WAL database takes the DMS lock, believes it is the first connection and TRUNCATES the -shm file
  /// JS has mmapped → SIGBUS (crash 2026-09-09). Readers therefore fall back to `fileState()` instead.
  static func withDatabase<T>(_ body: (OpaquePointer) -> T?) -> T? {
    KPWrites.withDirectAccess {
      guard let url = KP.dbURL, FileManager.default.fileExists(atPath: url.path) else { return nil }
      var handle: OpaquePointer?
      guard sqlite3_open_v2(url.path, &handle, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK, let db = handle else {
        if handle != nil { sqlite3_close(handle) }
        return nil
      }
      defer { sqlite3_close(db) }
      sqlite3_busy_timeout(db, 3000)
      return body(db)
    }
  }

  /// What every reader falls back to: the JSON state file the app writes after each batch of changes.
  /// Decoded once per file version — the intents and the quick-log sheet ask for it several times in a row.
  private static let stateLock = NSLock()
  nonisolated(unsafe) private static var stateCache: (stamp: Date, size: Int, state: KPWatchState)?
  static func fileState() -> KPWatchState? {
    guard let url = KP.stateURL,
          let v = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]),
          let stamp = v.contentModificationDate else { return nil }
    let size = v.fileSize ?? 0
    stateLock.lock(); defer { stateLock.unlock() }
    if let c = stateCache, c.stamp == stamp, c.size == size { return c.state }
    guard let s = KPWatchState.load() else { return nil }
    stateCache = (stamp, size, s)
    return s
  }

  private static let T = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

  /// A settings row. While JS owns the database only the keys the state file carries can be answered.
  static func meta(_ key: String) -> String? {
    withDatabase { meta($0, key) } ?? fileMeta(key)
  }

  private static func meta(_ db: OpaquePointer, _ key: String) -> String? {
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, "SELECT value FROM meta WHERE key=?", -1, &stmt, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(stmt) }
    sqlite3_bind_text(stmt, 1, key, -1, T)
    return sqlite3_step(stmt) == SQLITE_ROW ? str(stmt, 0) : nil
  }

  private static func fileMeta(_ key: String) -> String? {
    guard let s = fileState() else { return nil }
    switch key {
    case "current_account": return s.current_account
    case "location_enabled": return (s.location_enabled ?? false) ? "1" : "0"
    // Absent from an older state file: the preference is on unless it says otherwise, so nil reads as on.
    case "shortcut_notify": return (s.shortcut_notify ?? true) ? "1" : "0"
    case "pending_reminder": return s.pending_reminder
    case "home_lat": return s.home.map { String($0.lat) }
    case "home_lon": return s.home.map { String($0.lon) }
    default: return nil
    }
  }

  static func currentAccountId() -> String { meta("current_account") ?? "" }

  /// How many entries are waiting in the Pending queue — the number on the app's badge. nil while JS
  /// owns the database, where the count comes back in the reply to the write instead.
  static func pendingCount() -> Int? {
    withDatabase { db in
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM transactions WHERE deleted=0 AND pending=1", -1, &stmt, nil) == SQLITE_OK else { return nil }
      defer { sqlite3_finalize(stmt) }
      return sqlite3_step(stmt) == SQLITE_ROW ? Int(sqlite3_column_int(stmt, 0)) : nil
    }
  }

  /// Tags an earlier entry may not hand on to a new one (core `uncarriedTagIds`): every tag a trip was
  /// ever run on, a deleted trip's too, and every archived tag. A trip tag says when the money was
  /// spent, not what the shop is; only travel mode puts one on a new entry (`activeTripTagId`).
  static func uncarriedTagIds(_ db: OpaquePointer) -> Set<String> {
    var out = Set<String>()
    for sql in ["SELECT DISTINCT tag_id FROM budgets WHERE period='once' AND tag_id IS NOT NULL",
                "SELECT id FROM tags WHERE deleted=0 AND archived=1"] {
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { continue }
      while sqlite3_step(stmt) == SQLITE_ROW { out.insert(str(stmt, 0)) }
      sqlite3_finalize(stmt)
    }
    return out
  }

  /// The first column of every row `sql` returns, as text, with `binds` bound in order.
  static func queryStrings(_ db: OpaquePointer, _ sql: String, _ binds: [String]) -> [String] {
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return [] }
    defer { sqlite3_finalize(stmt) }
    for (i, b) in binds.enumerated() { sqlite3_bind_text(stmt, Int32(i + 1), b, -1, T) }
    var out: [String] = []
    while sqlite3_step(stmt) == SQLITE_ROW { out.append(str(stmt, 0)) }
    return out
  }

  /// Travel mode (core `activeTripTagId`): the tag every new expense gets while a trip runs — from its
  /// first day to its last, so one set up ahead tags nothing yet and one whose days are over tags
  /// nothing before the app comes up and ends it. `starts` and `ends` are local YYYY-MM-DD.
  static func activeTripTagId(_ db: OpaquePointer) -> String? {
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, "SELECT tag_id, starts, ends FROM budgets WHERE deleted=0 AND period='once' AND tag_id IS NOT NULL AND ended IS NULL ORDER BY starts DESC, rowid DESC LIMIT 1", -1, &stmt, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(stmt) }
    guard sqlite3_step(stmt) == SQLITE_ROW else { return nil }
    let t = str(stmt, 0), ends = str(stmt, 2)
    let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
    let today = f.string(from: Date())
    guard !t.isEmpty, str(stmt, 1) <= today, ends.isEmpty || today <= ends else { return nil }
    return t
  }

  static func accounts() -> [AccountRef] {
    withDatabase { accounts($0) } ?? fileState()?.accounts.map { .init(id: $0.id, name: $0.name, currency: $0.currency) } ?? []
  }

  private static func accounts(_ db: OpaquePointer) -> [AccountRef] {
    var stmt: OpaquePointer?
    // `numbers` arrived in schema v19; an automation can run before the app has migrated the file.
    let numbers = hasColumn(db, "accounts", "numbers")
    let sql = "SELECT id, name, currency\(numbers ? ", numbers" : "") FROM accounts WHERE deleted=0 AND archived=0 ORDER BY sort, name"
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return [] }
    defer { sqlite3_finalize(stmt) }
    var out: [AccountRef] = []
    while sqlite3_step(stmt) == SQLITE_ROW {
      out.append(.init(id: str(stmt, 0), name: KPPreset.name(str(stmt, 1), preset: "account"), currency: str(stmt, 2),
                       numbers: numbers ? jsonIds(str(stmt, 3)) : []))
    }
    return out
  }

  /// Whether a column exists — the direct path runs on whatever schema the file is at.
  /// A category's name in the app's language, as SQL over the row aliased `a`: its own translation
  /// (`categories.names`, v27, DATA.md rule 16) when it has one for this language, else the stored name —
  /// which `KPPreset.name` then translates if it is still a ready-made one. Core `categoryName`.
  static func nameSQL(_ db: OpaquePointer, _ a: String) -> String {
    guard hasColumn(db, "categories", "names") else { return "\(a).name" }
    let lang = KPL.language.filter { $0.isLetter || $0 == "-" }
    return "COALESCE(CASE WHEN json_valid(\(a).names) THEN NULLIF(TRIM(json_extract(\(a).names, '$.\"\(lang)\"')), '') END, \(a).name)"
  }

  static func hasColumn(_ db: OpaquePointer, _ table: String, _ column: String) -> Bool {
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM pragma_table_info(?) WHERE name=?", -1, &stmt, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(stmt) }
    sqlite3_bind_text(stmt, 1, table, -1, T); sqlite3_bind_text(stmt, 2, column, -1, T)
    return sqlite3_step(stmt) == SQLITE_ROW && sqlite3_column_int(stmt, 0) > 0
  }

  /// Just the accounts and which one is current — what an intent needs before it can write. `buildState()`
  /// also scans every transaction for tags, categories and history, which a card-payment automation
  /// throws away and cannot afford: Shortcuts gives it seconds, not tens of seconds.
  static func accountList() -> (accounts: [KPWatchState.Account], current: String) {
    if let r = withDatabase({ db -> (accounts: [KPWatchState.Account], current: String) in
      // Balance is not needed here — an intent never shows one — so 0 avoids joining the snapshot in.
      let list = accounts(db).map { KPWatchState.Account(id: $0.id, name: $0.name, currency: $0.currency, balance: 0, numbers: $0.numbers) }
      return (list, meta(db, "current_account") ?? "")
    }) { return r }
    if let s = fileState() { return (s.accounts, s.current_account) }
    return ([], "")
  }

  /// The account an intent should default to when none was picked: mirrors `KPWatchState.defaultAccount`.
  static func defaultAccount(_ accounts: [KPWatchState.Account], current: String) -> KPWatchState.Account? {
    accounts.first { $0.id == current } ?? accounts.first
  }

  /// Categories with folder name, description and usage, for the receipt reader. Folders are left
  /// out: the reader chooses what to file a receipt under, and a folder is not one of the answers.
  static func categoryRefs() -> [KPCategoryRef] {
    if let r = withDatabase({ categoryRefs($0) }) { return r }
    let cats = fileState()?.categories ?? []
    let folders = Set(cats.compactMap(\.parent_id))
    return cats.filter { $0.kind == "expense" && !folders.contains($0.id) }
      .map { .init(id: $0.id, name: $0.name, parent: $0.parent_name, description: $0.description, uses: $0.uses, types: $0.types ?? []) }
  }

  /// Works before the `description` column exists (older database): falls back to a query without it.
  private static func categoryRefs(_ db: OpaquePointer) -> [KPCategoryRef] {
    func run(_ sql: String, described: Bool, typed: Bool = false) -> [KPCategoryRef]? {
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return nil }
      defer { sqlite3_finalize(stmt) }
      sqlite3_bind_text(stmt, 1, sinceDay(), -1, T)
      var out: [KPCategoryRef] = []
      while sqlite3_step(stmt) == SQLITE_ROW {
        // Names as the app shows them (KPPreset); the description as the receipt reader matches it.
        let preset = opt(stmt, 5), parentPreset = opt(stmt, 6)
        out.append(.init(id: str(stmt, 0), name: KPPreset.name(str(stmt, 1), preset: preset), parent: opt(stmt, 2).map { KPPreset.name($0, preset: parentPreset) },
                         description: described ? KPPreset.matchText(opt(stmt, 3), preset: preset) : nil, uses: Int(sqlite3_column_int(stmt, 4)),
                         // Core `categoryTypes`: the stated list, else the preset's.
                         types: KPShops.types(typed ? opt(stmt, 7) : nil, preset: preset)))
      }
      return out
    }
    let uses = "(SELECT COUNT(*) FROM transactions t WHERE t.deleted=0 AND t.category_id=c.id AND t.date>=?) AS uses"
    let cn = nameSQL(db, "c"), pn = nameSQL(db, "p")
    // "Has nothing inside it" is what makes a row pickable, the same rule as core's `folderIds`.
    let leaf = "NOT EXISTS (SELECT 1 FROM categories k WHERE k.deleted=0 AND k.parent_id=c.id)"
    // Older databases lack `type` (v24), `preset` (v18) or `description`: each falls back to a query without it.
    return run("SELECT c.id, \(cn), \(pn), c.description, \(uses), c.preset, p.preset, c.type FROM categories c LEFT JOIN categories p ON p.id=c.parent_id WHERE c.deleted=0 AND c.kind='expense' AND \(leaf) ORDER BY c.sort, c.name", described: true, typed: true)
      ?? run("SELECT c.id, \(cn), \(pn), c.description, \(uses), c.preset, p.preset FROM categories c LEFT JOIN categories p ON p.id=c.parent_id WHERE c.deleted=0 AND c.kind='expense' AND \(leaf) ORDER BY c.sort, c.name", described: true)
      ?? run("SELECT c.id, \(cn), \(pn), c.description, \(uses), NULL, NULL FROM categories c LEFT JOIN categories p ON p.id=c.parent_id WHERE c.deleted=0 AND c.kind='expense' AND \(leaf) ORDER BY c.sort, c.name", described: true)
      ?? run("SELECT c.id, \(cn), \(pn), NULL, \(uses), NULL, NULL FROM categories c LEFT JOIN categories p ON p.id=c.parent_id WHERE c.deleted=0 AND c.kind='expense' AND \(leaf) ORDER BY c.sort, c.name", described: false)
      ?? []
  }

  /// Newest cached exchange rate (core `latestCachedRate`): quote units per 1 base, either direction.
  static func cachedRate(from: String, to: String) -> Double? {
    if from == to { return 1 }
    if let r = withDatabase({ cachedRate($0, from: from, to: to) }) { return r }
    guard let rates = fileState()?.rates else { return nil }
    if let r = rates["\(from)>\(to)"] { return r }
    if let r = rates["\(to)>\(from)"], r > 0 { return 1 / r }
    return nil
  }

  private static func cachedRate(_ db: OpaquePointer, from: String, to: String) -> Double? {
    func look(_ b: String, _ q: String) -> Double? {
      var stmt: OpaquePointer?
      guard sqlite3_prepare_v2(db, "SELECT rate FROM exchange_rates WHERE base=? AND quote=? ORDER BY day DESC LIMIT 1", -1, &stmt, nil) == SQLITE_OK else { return nil }
      defer { sqlite3_finalize(stmt) }
      sqlite3_bind_text(stmt, 1, b, -1, T); sqlite3_bind_text(stmt, 2, q, -1, T)
      return sqlite3_step(stmt) == SQLITE_ROW ? sqlite3_column_double(stmt, 0) : nil
    }
    if let r = look(from, to) { return r }
    if let r = look(to, from), r > 0 { return 1 / r }
    return nil
  }

  /// Every live category with its folder and the last-180-day usage count.
  static func categories() -> [KPWatchState.Category] {
    withDatabase { categories($0) } ?? fileState()?.categories ?? []
  }

  /// `c.description` arrived in a later migration, so an older database falls back to a NULL column.
  private static func categories(_ db: OpaquePointer) -> [KPWatchState.Category] {
    func run(_ described: String, _ presets: String = "c.preset, p.preset") -> [KPWatchState.Category]? {
      var stmt: OpaquePointer?
      let sql = """
        SELECT c.id, \(nameSQL(db, "c")), c.parent_id, \(nameSQL(db, "p")), c.kind, c.icon, c.color,
          (SELECT COUNT(*) FROM transactions t WHERE t.deleted=0 AND t.category_id=c.id AND t.date>=?) AS uses, \(described), \(presets)
        FROM categories c LEFT JOIN categories p ON p.id=c.parent_id WHERE c.deleted=0 ORDER BY c.sort, c.name
        """
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return nil }
      defer { sqlite3_finalize(stmt) }
      sqlite3_bind_text(stmt, 1, sinceDay(), -1, T)
      var out: [KPWatchState.Category] = []
      while sqlite3_step(stmt) == SQLITE_ROW {
        let preset = opt(stmt, 9), parentPreset = opt(stmt, 10)
        out.append(.init(id: str(stmt, 0), name: KPPreset.name(str(stmt, 1), preset: preset), parent_id: opt(stmt, 2),
                         parent_name: opt(stmt, 3).map { KPPreset.name($0, preset: parentPreset) }, kind: str(stmt, 4),
                         icon: opt(stmt, 5), color: opt(stmt, 6), uses: Int(sqlite3_column_int64(stmt, 7)), description: KPPreset.matchText(opt(stmt, 8), preset: preset)))
      }
      return out
    }
    return run("c.description") ?? run("c.description", "NULL, NULL") ?? run("NULL", "NULL, NULL") ?? []
  }

  /// Tags with recent usage, plus the category → tag co-occurrence counts the app's tag picker ranks by.
  static func tags() -> (tags: [KPWatchState.Tag], together: [String: [String: Int]]) {
    if let r = withDatabase({ tags($0) }) { return r }
    guard let s = fileState() else { return ([], [:]) }
    return (s.tags, s.together)
  }

  private static func tags(_ db: OpaquePointer) -> (tags: [KPWatchState.Tag], together: [String: [String: Int]]) {
    var usage: [String: Int] = [:]
    var together: [String: [String: Int]] = [:]
    var stmt: OpaquePointer?
    if sqlite3_prepare_v2(db, "SELECT category_id, tag_ids, date>=? FROM transactions WHERE deleted=0 AND tag_ids<>'[]'", -1, &stmt, nil) == SQLITE_OK {
      sqlite3_bind_text(stmt, 1, sinceDay(), -1, T)
      while sqlite3_step(stmt) == SQLITE_ROW {
        let cat = opt(stmt, 0)
        let ids = jsonIds(str(stmt, 1))
        let recent = sqlite3_column_int(stmt, 2) == 1
        for id in ids {
          if recent { usage[id, default: 0] += 1 }
          if let c = cat { together[c, default: [:]][id, default: 0] += 1 }
        }
      }
      sqlite3_finalize(stmt)
    }
    var out: [KPWatchState.Tag] = []
    if sqlite3_prepare_v2(db, "SELECT id, name, color, category_ids FROM tags WHERE deleted=0 ORDER BY name", -1, &stmt, nil) == SQLITE_OK {
      while sqlite3_step(stmt) == SQLITE_ROW {
        let id = str(stmt, 0)
        out.append(.init(id: id, name: str(stmt, 1), color: opt(stmt, 2), category_ids: jsonIds(str(stmt, 3)), uses: usage[id] ?? 0))
      }
      sqlite3_finalize(stmt)
    }
    return (out, together)
  }

  /// Latest transactions, newest first, titled the way the app's list shows them.
  static func history(limit: Int = 50) -> [KPWatchState.Tx] {
    if let r = withDatabase({ history($0, limit: limit) }) { return r }
    return Array((fileState()?.history ?? []).prefix(limit))
  }

  private static func history(_ db: OpaquePointer, limit: Int, presets: String = "c.preset, p.preset") -> [KPWatchState.Tx] {
    var stmt: OpaquePointer?
    let bankNote = hasColumn(db, "transactions", "bank_note") ? "t.bank_note" : "NULL"
    let sql = """
      SELECT t.id, t.date, t.amount_minor, a.currency, a.name, t.account_id, t.category_id, \(nameSQL(db, "c")), \(nameSQL(db, "p")), t.notes, t.payee, t.tag_ids, t.pending, t.transfer_id, \(presets), \(bankNote),
        t.place, t.lat, t.lon, t.entered_amount_minor, t.entered_currency
      FROM transactions t JOIN accounts a ON a.id=t.account_id
      LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN categories p ON p.id=c.parent_id
      WHERE t.deleted=0 ORDER BY t.date DESC, t.updated_at DESC LIMIT ?
      """
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
      return presets == "NULL, NULL" ? [] : history(db, limit: limit, presets: "NULL, NULL")   // a database before v18
    }
    defer { sqlite3_finalize(stmt) }
    sqlite3_bind_int(stmt, 1, Int32(limit))
    var out: [KPWatchState.Tx] = []
    while sqlite3_step(stmt) == SQLITE_ROW {
      let currency = str(stmt, 3)
      let cat = opt(stmt, 7).map { KPPreset.name($0, preset: opt(stmt, 14)) }, parent = opt(stmt, 8).map { KPPreset.name($0, preset: opt(stmt, 15)) }
      let notes = opt(stmt, 9), payee = opt(stmt, 10)
      let transfer = opt(stmt, 13) != nil
      // Named the way the app's list names it: the shop, then your note, then what the bank said.
      let firstLine = { (s: String?) in s?.split(separator: "\n").first.map(String.init).flatMap { $0.isEmpty ? nil : $0 } }
      let note = firstLine(notes) ?? firstLine(opt(stmt, 16))
      let title = transfer ? L10n.Common.transfer : (payee ?? note ?? cat ?? parent ?? L10n.Common.uncategorized)
      let catLabel: String? = transfer ? nil : (cat != nil ? (parent != nil ? "\(parent!) › \(cat!)" : cat) : parent)
      let sub = [KPPreset.name(str(stmt, 4), preset: "account"), catLabel].compactMap { $0 }.joined(separator: " · ")
      let real = { (i: Int32) in sqlite3_column_type(stmt, i) == SQLITE_NULL ? nil : sqlite3_column_double(stmt, i) }
      let capped = { (s: String?) in s.map { String($0.trimmingCharacters(in: .whitespacesAndNewlines).prefix(300)) }.flatMap { $0.isEmpty ? nil : $0 } }
      let enteredCurrency = opt(stmt, 21).flatMap { $0 == currency ? nil : $0 }
      let enteredMinor = sqlite3_column_type(stmt, 20) == SQLITE_NULL ? nil : Int(sqlite3_column_int64(stmt, 20))
      out.append(.init(id: str(stmt, 0), date: str(stmt, 1), title: title, sub: sub, amount: KPFormat.major(Int(sqlite3_column_int64(stmt, 2)), currency), currency: currency,
                       account_id: str(stmt, 5), category_id: opt(stmt, 6), tag_ids: jsonIds(str(stmt, 11)), pending: sqlite3_column_int(stmt, 12) == 1, transfer: transfer,
                       note: capped(notes), bank_note: capped(opt(stmt, 16)), place: opt(stmt, 17).flatMap { $0.isEmpty ? nil : $0 }, lat: real(18), lon: real(19),
                       entered_amount: enteredCurrency != nil ? enteredMinor.map { KPFormat.major($0, enteredCurrency!) } : nil, entered_currency: enteredMinor != nil ? enteredCurrency : nil))
    }
    return out
  }

  /// One bundle for the watch, built from a single connection. Balances and budgets come from the
  /// JS-written snapshot. While JS owns the database this *is* the file JS just wrote.
  static func buildState() -> KPWatchState {
    let snap = KPSnapshot.load()
    let built: KPWatchState? = withDatabase { db in
      let balances = Dictionary(uniqueKeysWithValues: (snap?.accounts ?? []).map { ($0.id, $0.balance) })
      let (tags, together) = tags(db)
      let icons = snap?.category_icons ?? [:]
      let cats = categories(db).map { c -> KPWatchState.Category in
        guard let i = icons[c.id] else { return c }
        return .init(id: c.id, name: c.name, parent_id: c.parent_id, parent_name: c.parent_name, kind: c.kind, icon: i.icon, color: i.color, uses: c.uses, description: c.description)
      }
      let f = ISO8601DateFormatter()
      return KPWatchState(
        generated_at: f.string(from: Date()), current_account: meta(db, "current_account") ?? "",
        accounts: accounts(db).map { .init(id: $0.id, name: $0.name, currency: $0.currency, balance: balances[$0.id] ?? 0) },
        categories: cats, tags: tags, together: together, history: history(db, limit: 50), snapshot: snap,
        location_enabled: meta(db, "location_enabled") == "1",
        home: home(db), shortcut_notify: meta(db, "shortcut_notify") != "0", pending_reminder: meta(db, "pending_reminder"), language: KPL.chosen)
    }
    if let built { return built }
    // JS owns the database. It writes the state file before every `updateWatch`, so this is current.
    guard var s = fileState() else { return .empty }
    if s.snapshot == nil { s.snapshot = snap }
    if s.language == nil { s.language = KPL.chosen }
    return s
  }

  private static func home(_ db: OpaquePointer) -> KPWatchState.Home? {
    guard let lat = meta(db, "home_lat").flatMap(Double.init), let lon = meta(db, "home_lon").flatMap(Double.init) else { return nil }
    return .init(lat: lat, lon: lon)
  }

  /// No category is suggested this close to home (core `HOME_RADIUS_M`).
  static let homeRadiusM: Double = 50
  /// "Here", with only a coordinate to go on (core `NEAR_RADIUS_M`). 80 m is roughly a fix's own
  /// error; the 150 m this used to be reached across the street and suggested the neighbour's category.
  static let nearRadiusM: Double = 80
  /// How far a row with the same place name may be and still be the same place (core `SAME_PLACE_RADIUS_M`).
  static let samePlaceRadiusM: Double = 2000

  /// A place name reduced to what counts as the same place. Mirrors core `placeKey`, which the app
  /// matches with — the two must agree or the same shop would be two places depending on who asked.
  static func placeKey(_ place: String) -> String {
    let folded = place.replacingOccurrences(of: "ł", with: "l").replacingOccurrences(of: "Ł", with: "L")
      .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX"))
    let parts = folded.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }
    return parts.joined(separator: " ")
  }

  /// Port of core `suggestCategoryAt`: what was filed at this place before, else what is filed
  /// around here. SQLite half only — nil while JS owns the database; the app target's
  /// `suggestCategoryNear` (native/KPWrites.swift) then asks JS instead, because the location
  /// history is far too big for the state file.
  static func localSuggestCategoryNear(lat: Double, lon: Double, place: String? = nil, radiusM: Double = nearRadiusM) -> String? {
    withDatabase { db in
      if let h = home(db), distanceMeters(lat, lon, h.lat, h.lon) <= homeRadiusM { return nil }
      let key = place.map(placeKey) ?? ""
      let skip = locationIgnored(db)
      if !key.isEmpty, let named = pickNearby(db, lat: lat, lon: lon, radiusM: samePlaceRadiusM, skip: skip, keep: { placeKey($0 ?? "") == key }) { return named }
      return pickNearby(db, lat: lat, lon: lon, radiusM: radiusM, skip: skip, keep: { _ in true })
    }
  }

  /// Mirrors core `locationIgnoredIds`: categories whose every type is placeless (parking, taxi —
  /// KPShops.placeless), plus meta `location_ignore` with each folder opened up, minus meta
  /// `location_allow`. Their rows are no evidence of what a place is, so the history search skips them.
  private static func locationIgnored(_ db: OpaquePointer) -> Set<String> {
    func ids(_ key: String) -> [String] {
      guard let raw = meta(db, key), let data = raw.data(using: .utf8) else { return [] }
      return (try? JSONSerialization.jsonObject(with: data)) as? [String] ?? []
    }
    var named = Set(ids("location_ignore"))
    var cats: [(id: String, parent: String?, types: [String])] = []
    var stmt: OpaquePointer?
    // Before v24 there is no `type` column: the preset alone answers.
    let typed = sqlite3_prepare_v2(db, "SELECT id, parent_id, type, preset FROM categories WHERE deleted=0", -1, &stmt, nil) == SQLITE_OK
    if !typed { sqlite3_finalize(stmt); stmt = nil; guard sqlite3_prepare_v2(db, "SELECT id, parent_id, NULL, preset FROM categories WHERE deleted=0", -1, &stmt, nil) == SQLITE_OK else { return named } }
    while sqlite3_step(stmt) == SQLITE_ROW { cats.append((str(stmt, 0), opt(stmt, 1), KPShops.types(opt(stmt, 2), preset: opt(stmt, 3)))) }
    sqlite3_finalize(stmt)
    var changed = !named.isEmpty
    while changed {
      changed = false
      for c in cats where c.parent.map(named.contains) == true && !named.contains(c.id) { named.insert(c.id); changed = true }
    }
    for c in cats where KPShops.isPlaceless(c.types) { named.insert(c.id) }
    return named.subtracting(ids("location_allow"))
  }

  /// The most-used category among rows within `radiusM` that `keep` accepts; ties go to the most
  /// recent, because the rows arrive newest first and the maximum below is stable.
  private static func pickNearby(_ db: OpaquePointer, lat: Double, lon: Double, radiusM: Double, skip: Set<String> = [], keep: (String?) -> Bool) -> String? {
    let dLat = radiusM / 111_000, dLon = radiusM / (111_000 * max(0.2, cos(lat * .pi / 180)))
    var stmt: OpaquePointer?
    let sql = """
      SELECT category_id, lat, lon, place FROM transactions WHERE deleted=0 AND transfer_id IS NULL AND category_id IS NOT NULL
      AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY date DESC LIMIT 200
      """
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(stmt) }
    sqlite3_bind_double(stmt, 1, lat - dLat); sqlite3_bind_double(stmt, 2, lat + dLat)
    sqlite3_bind_double(stmt, 3, lon - dLon); sqlite3_bind_double(stmt, 4, lon + dLon)
    var counts: [String: Int] = [:]
    var order: [String] = []
    while sqlite3_step(stmt) == SQLITE_ROW {
      let rlat = sqlite3_column_double(stmt, 1), rlon = sqlite3_column_double(stmt, 2)
      if distanceMeters(lat, lon, rlat, rlon) > radiusM { continue }
      if !keep(opt(stmt, 3)) { continue }
      let id = str(stmt, 0)
      if skip.contains(id) { continue }
      if counts[id] == nil { order.append(id) }
      counts[id, default: 0] += 1
    }
    return order.max { counts[$0]! < counts[$1]! }
  }

  /// What history knows about a name before an entry for it is written: the category and tags it was
  /// filed under last time, and where it was seen. Mirrors core `payeeHistory` (packages/core/src/payee.ts).
  struct PayeeHistory {
    /// From one single past row, together with `tagIds`: they describe the same past decision.
    var categoryId: String?
    var tagIds: [String] = []
    /// Where the name was last seen — the newest past entry for it that recorded a location.
    var place: String?
    var lat: Double?
    var lon: Double?
    /// How many different (category, tags) pairs this name was ever filed under (core `payeeOptions`).
    var variants: Int = 0
    /// How the row that supplied the category and tags was found — "exact", "chain" or "similar", nil when
    /// nothing was found (core `PayeeMatch`). A first-word match is a guess: "BLIK INTERNET:
    /// FLYSTORE.PL" and "BLIK INTERNET: ALLEGRO.PL" share everything except the shop.
    var match: String?
    /// The amount chose between the ways this name was filed (`pickByAmount`): "sure" when it settles
    /// it, "near" when it only points one way, nil when it was not asked or said nothing.
    var byAmount: String?
    /// History has a category for this name, by whatever route — enough to fill the field in.
    var filedBefore: Bool { categoryId != nil }
    /// …and it was this very name, so the entry is already understood and needs no trip through the
    /// pending queue (core `isTrustedFiling`).
    var trusted: Bool { categoryId != nil && (match == "exact" || match == "chain") }
    /// The same shop, filed more than one way — fuel one week, a hot dog the next. History can only
    /// repeat the last of them, so nothing here is a decision: the entry has to be asked about.
    var ambiguous: Bool { variants > 1 }
    static let none = PayeeHistory()
  }

  /**
   Words that say how the money moved, not who received it — "BLIK INTERNET: FLYSTORE.PL". As a
   name's first word they say nothing about the shop, and matching on them files a bookshop under
   groceries because both were paid for with BLIK.

   The same list lives in core (`METHOD_WORDS`, packages/core/src/payee.ts) and in the parser
   (`KPPaymentText.methodWords`). It cannot be shared: this file is compiled on its own into the
   widget and watch targets and by the parity harness, and the parser is compiled on its own by
   scripts/payment-parse. The parity harness is what catches them drifting apart.
   */
  private static let methodWords: Set<String> = [
    "blik", "przelew", "przelewy", "przelewy24", "p24", "payu", "tpay", "dotpay", "paypal",
    "platnosc", "platnosci", "zakup", "zakupy", "karta", "karty", "internet", "online", "ecommerce",
    "mobile", "apple", "google", "pay", "visa", "mastercard", "payment", "transfer", "oplata", "web",
    "переказ", "оплата", "платеж", "платіж",
  ]

  static func isMethodWord(_ word: String) -> Bool {
    let folded = word.replacingOccurrences(of: "ł", with: "l").replacingOccurrences(of: "Ł", with: "L")
      .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX"))
    return methodWords.contains(folded.components(separatedBy: CharacterSet.alphanumerics.inverted).joined())
  }

  /// SQLite half only — nil while JS owns the database; the app target's `payeeHistory`
  /// (native/KPWrites.swift) then asks JS instead. The answer is not in the state file: it carries
  /// neither payees nor notes.
  static func localPayeeHistory(payee: String?, note: String?) -> PayeeHistory? {
    withDatabase { payeeHistory($0, payee: payee, note: note) }
  }

  /**
   Which of the ways a name was filed this amount belongs to — the rent (4 323.99 every month) or the
   service charges (500–670), both paid to the landlord. Mirrors core `pickByAmount`
   (packages/core/src/payee.ts), rule for rule:

   - the same amount, filed one way only: sure;
   - inside one way's range, with two payments or more behind it, and no other way within 10 %: sure;
   - within 10 % of one way's range and no other's: a lead, not a decision.

   Only past payments in the same direction and currency count, and only with two ways or more.
   */
  static func pickByAmount(_ rows: [(key: String, amountMinor: Int, sameCurrency: Bool)], _ amountMinor: Int) -> (key: String, sure: Bool)? {
    let target = abs(amountMinor)
    guard target > 0 else { return nil }
    let sign = amountMinor.signum()
    var order: [String] = []
    var ways: [String: [Int]] = [:]
    for r in rows where r.sameCurrency && r.amountMinor.signum() == sign {
      if ways[r.key] == nil { order.append(r.key) }
      ways[r.key, default: []].append(abs(r.amountMinor))
    }
    guard ways.count >= 2 else { return nil }
    let exact = order.filter { ways[$0]!.contains(target) }
    if exact.count > 1 { return nil }
    if let key = exact.first { return (key, ways[key]!.filter { $0 == target }.count >= 2) }
    // Integers only: within 10 % of [min, max] is 10·target ∈ [9·min, 11·max].
    let near = order.filter { target * 10 >= ways[$0]!.min()! * 9 && target * 10 <= ways[$0]!.max()! * 11 }
    guard near.count == 1, let key = near.first else { return nil }
    return (key, false)
  }

  private static func payeeHistory(_ db: OpaquePointer, payee: String?, note: String?,
                                   amountMinor: Int? = nil, accountId: String? = nil) -> PayeeHistory {
    var out = PayeeHistory()
    let shop = payee?.trimmingCharacters(in: .whitespacesAndNewlines)
    // The whole note, not its first line: an automation writes one line, and an exact match is the
    // only rule that cannot file an entry under the wrong thing.
    let title = note?.trimmingCharacters(in: .whitespacesAndNewlines)
    // The shop's exact name first, then the note's, then the shop's first word, so different branches
    // of one chain ("ZABKA ZE212 K.5" / "ZABKA NANO 3087") still find each other. A name matches
    // whether it was filed as a payee or as a note: a Shortcut with only a note writes it into `notes`,
    // and the automation from v23 writes the bank's own words into `bank_note`.
    let bankCol = hasColumn(db, "transactions", "bank_note")
    let byName = "(payee = ? COLLATE NOCASE OR notes = ? COLLATE NOCASE\(bankCol ? " OR bank_note = ? COLLATE NOCASE" : ""))"
    let names = { (n: String) in Array(repeating: n, count: bankCol ? 3 : 2) }
    // A friend's share of a purchase (v25, DATA.md rule 23) carries the shop's name but is not a
    // payment at that shop of yours, so it never answers what the shop is.
    let mine = hasColumn(db, "transactions", "person_id") ? " AND person_id IS NULL" : ""
    var tries: [(clause: String, binds: [String], exact: Bool, match: String)] = []
    if let s = shop, !s.isEmpty { tries.append((byName, names(s), true, "exact")) }
    if let t = title, !t.isEmpty, t.lowercased() != shop?.lowercased() { tries.append((byName, names(t), true, "exact")) }
    // A chain everybody knows, in any branch (core `nameTries`): "Sklep Lidl 161941, Wroclaw" and
    // "LIDL 0874" are one shop, and what was filed for one branch is a decision for the next.
    if let s = shop, let chain = KPShops.chain(s), chain.count >= 4, KPShops.normalize(s) != chain {
      tries.append(("payee LIKE ? COLLATE NOCASE", ["%" + chain + "%"], true, "chain"))
    }
    // A first word that says how you paid is no name at all, so there is nothing to widen to.
    if let s = shop, let head = s.split(separator: " ").first.map(String.init), head.count >= 3, head != s,
       !isMethodWord(head) {
      tries.append(("payee LIKE ? COLLATE NOCASE", [head + "%"], false, "similar"))
    }
    guard !tries.isEmpty else { return out }

    /// The newest past entry matching any of the names above, in that order, that also satisfies `has`.
    /// Returns a stepped statement the caller reads and finalizes, and whether the name matched exactly.
    func newest(_ cols: String, _ has: String) -> (stmt: OpaquePointer, exact: Bool)? {
      for t in tries {
        var stmt: OpaquePointer?
        let sql = "SELECT \(cols) FROM transactions WHERE deleted=0 AND transfer_id IS NULL\(mine) AND \(has) AND \(t.clause) ORDER BY date DESC LIMIT 1"
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { continue }
        for (i, b) in t.binds.enumerated() { sqlite3_bind_text(stmt, Int32(i + 1), b, -1, T) }
        if sqlite3_step(stmt) == SQLITE_ROW, let stmt { return (stmt, t.exact) }
        sqlite3_finalize(stmt)
      }
      return nil
    }
    // Tags an earlier entry cannot hand on — a trip's, and archived ones (core `uncarriedTagIds`).
    let skip = uncarriedTagIds(db)
    /// The filed rows (category, tags it may hand on) for the first name that has any, newest first.
    /// A row whose only tags are ones it cannot hand on was never filed as far as the shop goes.
    var filed: (rows: [(categoryId: String?, tagIds: [String], amountMinor: Int, currency: String?)], match: String)?
    for t in tries {
      var stmt: OpaquePointer?
      let sql = "SELECT category_id, tag_ids, amount_minor, (SELECT currency FROM accounts a WHERE a.id = transactions.account_id) FROM transactions WHERE deleted=0 AND transfer_id IS NULL\(mine) AND (category_id IS NOT NULL OR tag_ids <> '[]') AND \(t.clause) ORDER BY date DESC LIMIT 200"
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { continue }
      for (i, b) in t.binds.enumerated() { sqlite3_bind_text(stmt, Int32(i + 1), b, -1, T) }
      var rows: [(categoryId: String?, tagIds: [String], amountMinor: Int, currency: String?)] = []
      while sqlite3_step(stmt) == SQLITE_ROW {
        let row = (categoryId: opt(stmt, 0), tagIds: jsonIds(str(stmt, 1)).filter { !skip.contains($0) },
                   amountMinor: Int(sqlite3_column_int64(stmt, 2)), currency: opt(stmt, 3))
        if row.categoryId != nil || !row.tagIds.isEmpty { rows.append(row) }
      }
      sqlite3_finalize(stmt)
      if !rows.isEmpty { filed = (rows, t.match); break }
    }
    // Category and tags come from whichever single row matches, so they always describe one past
    // decision; a row with tags but no category still counts.
    if let filed, let first = filed.rows.first {
      out.categoryId = first.categoryId
      out.tagIds = first.tagIds
      out.match = filed.match
      // How many ways this name was filed, so a caller can tell a decision from a coin toss — over
      // the same name that answered above, and with a trip's tag not making a way of its own.
      out.variants = Set(filed.rows.map { "\($0.categoryId ?? "")|\($0.tagIds.sorted().joined(separator: ","))" }).count
      // One name filed more than one way — the rent and the service charges, both to the landlord —
      // and a payment whose amount may say which this is. Rows under a retired category are no way
      // to choose (core `filedWays`); an amount that settles it makes this payment one way.
      if let amountMinor, out.variants > 1 {
        let currency = accountId.flatMap { id in queryStrings(db, "SELECT currency FROM accounts WHERE id=?", [id]).first }
        let gone = Set(queryStrings(db, "SELECT id FROM categories WHERE deleted=0 AND (archived=1 OR parent_id IN (SELECT id FROM categories WHERE deleted=0 AND archived=1))", []))
        let ways = filed.rows.filter { $0.categoryId.map { !gone.contains($0) } ?? true }
        let key = { (r: (categoryId: String?, tagIds: [String], amountMinor: Int, currency: String?)) in
          "\(r.categoryId ?? "")|\(r.tagIds.sorted().joined(separator: ","))" }
        let rows = ways.map { (key: key($0), amountMinor: $0.amountMinor, sameCurrency: currency != nil && $0.currency == currency) }
        if let pick = pickByAmount(rows, amountMinor), let way = ways.first(where: { key($0) == pick.key }) {
          out.categoryId = way.categoryId
          out.tagIds = way.tagIds
          out.byAmount = pick.sure ? "sure" : "near"
          if pick.sure { out.variants = 1 }
        }
      }
    }
    // Where the shop is, though, is a fact of its own — the newest entry that recorded a location,
    // whether or not that is the entry the category came from.
    if let hit = newest("place, lat, lon", "((place IS NOT NULL AND place <> '') OR lat IS NOT NULL)") {
      out.place = opt(hit.stmt, 0)
      if sqlite3_column_type(hit.stmt, 1) != SQLITE_NULL { out.lat = sqlite3_column_double(hit.stmt, 1) }
      if sqlite3_column_type(hit.stmt, 2) != SQLITE_NULL { out.lon = sqlite3_column_double(hit.stmt, 2) }
      sqlite3_finalize(hit.stmt)
    }
    return out
  }

  /// What history knows about a card payment before it is written: what this shop was filed under
  /// before, and the entry that may already be this very charge.
  struct PaymentContext {
    var history: PayeeHistory = .none
    var twin: Twin?
    /// An entry for the same account and the same amount, made minutes ago — almost certainly the
    /// other notification for one tap, or iOS re-delivering the first one. Pending **or not**: a
    /// recognised shop now leaves the queue by itself, and the second notification must still find it.
    /// Its own fields come back so the caller can fill the gaps of one that is still pending.
    struct Twin { let id: String; let payee: String?; let place: String?; let categoryId: String?; let pending: Bool }
  }

  /// SQLite half only — nil while JS owns the database; the app target's `paymentContext`
  /// (native/KPWrites.swift) then asks JS instead. Neither answer fits in the state file: it carries
  /// no payees and no pending rows.
  static func localPaymentContext(accountId: String, amountMinor: Int, payee: String?, note: String?, withinMinutes: Int) -> PaymentContext? {
    withDatabase { paymentContext($0, accountId: accountId, amountMinor: amountMinor, payee: payee, note: note, withinMinutes: withinMinutes) }
  }

  private static func paymentContext(_ db: OpaquePointer, accountId: String, amountMinor: Int, payee: String?, note: String?, withinMinutes: Int) -> PaymentContext {
    var out = PaymentContext(history: payeeHistory(db, payee: payee, note: note, amountMinor: amountMinor, accountId: accountId))
    let since = isoFormatter.string(from: Date(timeIntervalSinceNow: -Double(withinMinutes) * 60))
    var stmt: OpaquePointer?
    let sql = "SELECT id, payee, place, category_id, pending FROM transactions WHERE deleted=0 AND account_id=? AND amount_minor=? AND date>=? ORDER BY date DESC LIMIT 1"
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return out }
    sqlite3_bind_text(stmt, 1, accountId, -1, T); sqlite3_bind_int(stmt, 2, Int32(amountMinor)); sqlite3_bind_text(stmt, 3, since, -1, T)
    if sqlite3_step(stmt) == SQLITE_ROW {
      out.twin = .init(id: str(stmt, 0), payee: opt(stmt, 1), place: opt(stmt, 2), categoryId: opt(stmt, 3), pending: sqlite3_column_int(stmt, 4) == 1)
    }
    sqlite3_finalize(stmt)
    return out
  }

  /// Fill the empty fields of an existing *pending* entry (never overwrite): the second notification
  /// for one payment usually knows something the first did not — Wallet has the tidy shop name, the
  /// bank app the city. With `confirm`, an entry that ends up with a category also leaves the pending
  /// queue, because history has already filed this shop. Returns false when there was nothing to do.
  @discardableResult
  static func fillIn(id: String, payee: String?, place: String?, categoryId: String?, tagIds: [String] = [],
                     lat: Double? = nil, lon: Double? = nil, confirm: Bool = false) -> Bool {
    withDatabase { fillIn($0, id: id, payee: payee, place: place, categoryId: categoryId, tagIds: tagIds, lat: lat, lon: lon, confirm: confirm) } ?? false
  }

  private static func fillIn(_ db: OpaquePointer, id: String, payee: String?, place: String?, categoryId: String?, tagIds: [String],
                             lat: Double?, lon: Double?, confirm: Bool) -> Bool {
    // (column, value to write, that column's own "nothing here yet" value) — tags are empty as '[]', not ''.
    var sets: [(col: String, value: String, blank: String)] = [("payee", payee ?? "", ""), ("place", place ?? "", ""), ("category_id", categoryId ?? "", "")]
      .filter { !$0.value.isEmpty }
    if !tagIds.isEmpty { sets.append(("tag_ids", "[" + tagIds.map { "\"\($0)\"" }.joined(separator: ",") + "]", "[]")) }
    // A location the row has not got: both halves or neither, so a half-filled point can never happen.
    var coords: [(col: String, value: Double)] = []
    if let lat, let lon { coords = [("lat", lat), ("lon", lon)] }
    // "Understood now" is exactly "it has a category once this fill-in is done".
    let clears = confirm && (categoryId?.isEmpty == false)
    guard !sets.isEmpty || !coords.isEmpty || clears else { return false }
    // COALESCE over NULLIF keeps this a fill-in: a column that already holds something is left alone.
    var assignments = sets.map { "\($0.col)=COALESCE(NULLIF(\($0.col), '\($0.blank)'), ?)" } + coords.map { "\($0.col)=COALESCE(\($0.col), ?)" }
    // Unlike the fill-ins above this one does overwrite, and it may only ever turn pending off.
    if clears { assignments.append("pending=0") }
    let sql = "UPDATE transactions SET updated_at=?, \(assignments.joined(separator: ", ")) WHERE id=? AND deleted=0 AND pending=1"
    sqlite3_exec(db, "BEGIN", nil, nil, nil)
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { sqlite3_exec(db, "ROLLBACK", nil, nil, nil); return false }
    sqlite3_bind_int64(stmt, 1, sqlite3_int64(Int(Date().timeIntervalSince1970 * 1000)))
    for (i, s) in sets.enumerated() { sqlite3_bind_text(stmt, Int32(i + 2), s.value, -1, T) }
    for (i, c) in coords.enumerated() { sqlite3_bind_double(stmt, Int32(sets.count + i + 2), c.value) }
    sqlite3_bind_text(stmt, Int32(sets.count + coords.count + 2), id, -1, T)
    let ok = sqlite3_step(stmt) == SQLITE_DONE && sqlite3_changes(db) > 0
    sqlite3_finalize(stmt)
    let ok2 = ok && queueOutbox(db, table: "transactions", id: id)
    sqlite3_exec(db, ok && ok2 ? "COMMIT" : "ROLLBACK", nil, nil, nil)
    return ok && ok2
  }

  /// Rough great-circle distance in metres; good enough for "same shop" (core `distanceMeters`).
  static func distanceMeters(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
    let r = 6_371_000.0, dLat = (lat2 - lat1) * .pi / 180, dLon = (lon2 - lon1) * .pi / 180
    let a = sin(dLat / 2) * sin(dLat / 2) + cos(lat1 * .pi / 180) * cos(lat2 * .pi / 180) * sin(dLon / 2) * sin(dLon / 2)
    return 2 * r * atan2(sqrt(a), sqrt(1 - a))
  }

  /// Insert an expense (negative) or income (positive) in minor units and record it as changed.
  /// Why the last write failed (SQLite message or "no database"); shown on the watch's Sync page.
  nonisolated(unsafe) static var lastError: String?

  @discardableResult
  static func addTransaction(id: String? = nil, accountId: String, amountMinor: Int, categoryId: String?, tagIds: [String] = [], note: String?, payee: String? = nil,
                             lat: Double? = nil, lon: Double? = nil, place: String? = nil, pending: Bool = false, date: String? = nil, source: String? = nil,
                             enteredMinor: Int? = nil, enteredCurrency: String? = nil, rate: Double? = nil, bank: KPBankRef? = nil, bankNote: String? = nil) -> Bool {
    lastError = nil
    guard let ok = withDatabase({ db -> Bool in
      addTransaction(db, id: id, accountId: accountId, amountMinor: amountMinor, categoryId: categoryId, tagIds: tagIds, note: note, payee: payee,
                     lat: lat, lon: lon, place: place, pending: pending, date: date, source: source,
                     enteredMinor: enteredMinor, enteredCurrency: enteredCurrency, rate: rate, bank: bank, bankNote: bankNote)
    }) else { lastError = L10n.Common.noDatabase; return false }
    return ok
  }

  /// `enteredMinor`/`enteredCurrency`/`rate` are the cross-currency columns: what the bank actually
  /// charged, in the currency it printed, and the rate used to express it in the account's. They are
  /// what lets a converted row be checked — and corrected — instead of being taken on trust.
  private static func addTransaction(_ db: OpaquePointer, id: String?, accountId: String, amountMinor: Int, categoryId: String?, tagIds: [String], note: String?, payee: String?,
                                     lat: Double?, lon: Double?, place: String?, pending: Bool, date: String?, source: String? = nil,
                                     enteredMinor: Int? = nil, enteredCurrency: String? = nil, rate: Double? = nil, bank: KPBankRef? = nil, bankNote: String? = nil) -> Bool {
    let id = (id?.isEmpty == false ? id! : UUID().uuidString.lowercased())
    let now = Int(Date().timeIntervalSince1970 * 1000)
    let iso = date ?? isoNow()
    // Travel mode: the trip tag rides along on everything logged from the watch or a Shortcut too.
    var allTags = tagIds
    if let trip = activeTripTagId(db), !allTags.contains(trip) { allTags.append(trip) }
    let tags = "[" + allTags.map { "\"\($0)\"" }.joined(separator: ",") + "]"
    sqlite3_exec(db, "BEGIN", nil, nil, nil)
    var stmt: OpaquePointer?
    // `bank_ref` arrived in schema v19, and the automation can run before the app has migrated the file:
    // then the row is written without it and pairs by hand rather than not at all.
    let bankRef = hasColumn(db, "transactions", "bank_ref") ? bank?.json : nil
    // `bank_note` (v23) the same way: before the app has migrated, what the bank said goes where it
    // always went, after the note, rather than nowhere.
    var note = note, bankNote = bankNote?.isEmpty == false ? bankNote : nil
    if let b = bankNote, !hasColumn(db, "transactions", "bank_note") {
      note = [note, b].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: "\n")
      bankNote = nil
    }
    let extra = [bankRef != nil ? "bank_ref" : nil, bankNote != nil ? "bank_note" : nil].compactMap { $0 }
    let sql = """
      INSERT INTO transactions (id, updated_at, deleted, account_id, date, amount_minor, category_id, payee, notes, tag_ids, pending, transfer_id,
        entered_amount_minor, entered_currency, exchange_rate, recurring_id, lat, lon, place, source\(extra.map { ", \($0)" }.joined()))
      VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?, ?, ?, ?\(String(repeating: ", ?", count: extra.count)))
      """
    guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { lastError = String(cString: sqlite3_errmsg(db)); sqlite3_exec(db, "ROLLBACK", nil, nil, nil); return false }
    sqlite3_bind_text(stmt, 1, id, -1, T)
    sqlite3_bind_int64(stmt, 2, sqlite3_int64(now))
    sqlite3_bind_text(stmt, 3, accountId, -1, T)
    sqlite3_bind_text(stmt, 4, iso, -1, T)
    sqlite3_bind_int64(stmt, 5, sqlite3_int64(amountMinor))
    if let c = categoryId, !c.isEmpty { sqlite3_bind_text(stmt, 6, c, -1, T) } else { sqlite3_bind_null(stmt, 6) }
    if let p = payee, !p.isEmpty { sqlite3_bind_text(stmt, 7, p, -1, T) } else { sqlite3_bind_null(stmt, 7) }
    if let n = note, !n.isEmpty { sqlite3_bind_text(stmt, 8, n, -1, T) } else { sqlite3_bind_null(stmt, 8) }
    sqlite3_bind_text(stmt, 9, tags, -1, T)
    sqlite3_bind_int(stmt, 10, pending ? 1 : 0)
    // Both halves or neither: an entered amount without its currency says nothing.
    if let e = enteredMinor, let c = enteredCurrency, !c.isEmpty {
      sqlite3_bind_int64(stmt, 11, sqlite3_int64(e)); sqlite3_bind_text(stmt, 12, c, -1, T)
    } else { sqlite3_bind_null(stmt, 11); sqlite3_bind_null(stmt, 12) }
    if let r = rate, r > 0 { sqlite3_bind_double(stmt, 13, r) } else { sqlite3_bind_null(stmt, 13) }
    if let la = lat, let lo = lon { sqlite3_bind_double(stmt, 14, la); sqlite3_bind_double(stmt, 15, lo) } else { sqlite3_bind_null(stmt, 14); sqlite3_bind_null(stmt, 15) }
    if let p = place, !p.isEmpty { sqlite3_bind_text(stmt, 16, p, -1, T) } else { sqlite3_bind_null(stmt, 16) }
    if let s = source, !s.isEmpty { sqlite3_bind_text(stmt, 17, s, -1, T) } else { sqlite3_bind_null(stmt, 17) }
    var next: Int32 = 18
    if let b = bankRef { sqlite3_bind_text(stmt, next, b, -1, T); next += 1 }
    if let b = bankNote { sqlite3_bind_text(stmt, next, b, -1, T) }
    let ok = sqlite3_step(stmt) == SQLITE_DONE
    if !ok { lastError = String(cString: sqlite3_errmsg(db)) }
    sqlite3_finalize(stmt)
    let ok2 = ok && queueOutbox(db, table: "transactions", id: id)
    if ok && !ok2 { lastError = String(cString: sqlite3_errmsg(db)) }
    sqlite3_exec(db, ok && ok2 ? "COMMIT" : "ROLLBACK", nil, nil, nil)
    return ok && ok2
  }

  /// Tombstone a transaction (the app's `remove`), so the deletion propagates through a backup merge.
  @discardableResult
  static func deleteTransaction(id: String) -> Bool {
    withDatabase { deleteTransaction($0, id: id) } ?? false
  }

  private static func deleteTransaction(_ db: OpaquePointer, id: String) -> Bool {
    sqlite3_exec(db, "BEGIN", nil, nil, nil)
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, "UPDATE transactions SET deleted=1, updated_at=? WHERE id=?", -1, &stmt, nil) == SQLITE_OK else { sqlite3_exec(db, "ROLLBACK", nil, nil, nil); return false }
    sqlite3_bind_int64(stmt, 1, sqlite3_int64(Int(Date().timeIntervalSince1970 * 1000)))
    sqlite3_bind_text(stmt, 2, id, -1, T)
    let ok = sqlite3_step(stmt) == SQLITE_DONE && sqlite3_changes(db) > 0
    sqlite3_finalize(stmt)
    let ok2 = ok && queueOutbox(db, table: "transactions", id: id)
    sqlite3_exec(db, ok && ok2 ? "COMMIT" : "ROLLBACK", nil, nil, nil)
    return ok && ok2
  }

  /// Approve a pending entry (core `approvePending`): both legs of a transfer, never half of one. A
  /// category, when given, files a plain entry first; a transfer keeps its own. Without the app running
  /// the accounts learn their numbers from the next approval made there instead.
  @discardableResult
  static func approve(id: String, categoryId: String?) -> Bool {
    withDatabase { approve($0, id: id, categoryId: categoryId) } ?? false
  }

  private static func approve(_ db: OpaquePointer, id: String, categoryId: String?) -> Bool {
    var ids: [String] = []
    var stmt: OpaquePointer?
    let pick = """
      SELECT id FROM transactions WHERE deleted=0 AND pending=1 AND (id=?1 OR (transfer_id IS NOT NULL AND
        transfer_id=(SELECT transfer_id FROM transactions WHERE id=?1)))
      """
    guard sqlite3_prepare_v2(db, pick, -1, &stmt, nil) == SQLITE_OK else { return false }
    sqlite3_bind_text(stmt, 1, id, -1, T)
    while sqlite3_step(stmt) == SQLITE_ROW { ids.append(str(stmt, 0)) }
    sqlite3_finalize(stmt)
    guard !ids.isEmpty else { return false }
    let now = sqlite3_int64(Int(Date().timeIntervalSince1970 * 1000))
    sqlite3_exec(db, "BEGIN", nil, nil, nil)
    var ok = true
    for rid in ids {
      let category = rid == id && categoryId?.isEmpty == false ? categoryId : nil
      let sql = "UPDATE transactions SET pending=0, updated_at=?\(category != nil ? ", category_id=?" : "") WHERE id=?\(category != nil ? " AND transfer_id IS NULL" : "")"
      guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { ok = false; break }
      sqlite3_bind_int64(stmt, 1, now)
      if let c = category { sqlite3_bind_text(stmt, 2, c, -1, T); sqlite3_bind_text(stmt, 3, rid, -1, T) } else { sqlite3_bind_text(stmt, 2, rid, -1, T) }
      ok = sqlite3_step(stmt) == SQLITE_DONE
      sqlite3_finalize(stmt)
      // A category for a transfer matches nothing above; the leg is approved as it is.
      if ok, category != nil, sqlite3_changes(db) == 0 {
        guard sqlite3_prepare_v2(db, "UPDATE transactions SET pending=0, updated_at=? WHERE id=?", -1, &stmt, nil) == SQLITE_OK else { ok = false; break }
        sqlite3_bind_int64(stmt, 1, now); sqlite3_bind_text(stmt, 2, rid, -1, T)
        ok = sqlite3_step(stmt) == SQLITE_DONE
        sqlite3_finalize(stmt)
      }
      if !ok || !queueOutbox(db, table: "transactions", id: rid) { ok = false; break }
    }
    sqlite3_exec(db, ok ? "COMMIT" : "ROLLBACK", nil, nil, nil)
    return ok
  }

  /// Fill in the place name later (reverse geocoding finishes after the write).
  @discardableResult
  static func updatePlace(id: String, place: String) -> Bool {
    withDatabase { updatePlace($0, id: id, place: place) } ?? false
  }

  private static func updatePlace(_ db: OpaquePointer, id: String, place: String) -> Bool {
    sqlite3_exec(db, "BEGIN", nil, nil, nil)
    var stmt: OpaquePointer?
    guard sqlite3_prepare_v2(db, "UPDATE transactions SET place=?, updated_at=? WHERE id=? AND deleted=0 AND place IS NULL", -1, &stmt, nil) == SQLITE_OK else { sqlite3_exec(db, "ROLLBACK", nil, nil, nil); return false }
    sqlite3_bind_text(stmt, 1, place, -1, T)
    sqlite3_bind_int64(stmt, 2, sqlite3_int64(Int(Date().timeIntervalSince1970 * 1000)))
    sqlite3_bind_text(stmt, 3, id, -1, T)
    let ok = sqlite3_step(stmt) == SQLITE_DONE && sqlite3_changes(db) > 0
    sqlite3_finalize(stmt)
    let ok2 = ok && queueOutbox(db, table: "transactions", id: id)
    sqlite3_exec(db, ok && ok2 ? "COMMIT" : "ROLLBACK", nil, nil, nil)
    return ok && ok2
  }

  private static func queueOutbox(_ db: OpaquePointer, table: String, id: String) -> Bool {
    var s: OpaquePointer?
    guard sqlite3_prepare_v2(db, "INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)", -1, &s, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(s) }
    sqlite3_bind_text(s, 1, table, -1, T)
    sqlite3_bind_text(s, 2, id, -1, T)
    return sqlite3_step(s) == SQLITE_DONE
  }

  // MARK: helpers

  static func jsonIds(_ s: String) -> [String] {
    guard let d = s.data(using: .utf8), let arr = try? JSONSerialization.jsonObject(with: d) as? [String] else { return [] }
    return arr
  }
  private static func str(_ stmt: OpaquePointer?, _ i: Int32) -> String {
    guard let c = sqlite3_column_text(stmt, i) else { return "" }
    return String(cString: c)
  }
  private static func opt(_ stmt: OpaquePointer?, _ i: Int32) -> String? {
    sqlite3_column_type(stmt, i) == SQLITE_NULL ? nil : str(stmt, i)
  }
  /// yyyy-MM-dd 180 days ago, the usage window of the app's pickers.
  private static func sinceDay() -> String { KPFormat.dayParser.string(from: Date(timeIntervalSinceNow: -180 * 86_400)) }
  private static let isoFormatter: DateFormatter = {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd'T'HH:mm:ssxxx"
    return f
  }()
  /// 2026-09-07T14:32:37+02:00 — same shape the app writes.
  static func isoNow() -> String { isoFormatter.string(from: Date()) }
}
