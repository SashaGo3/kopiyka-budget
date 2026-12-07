import Foundation

extension KPWrites {
  struct Result {
    let ok: Bool
    let error: String?
    let reply: [String: Any]
    static let ok = Result(ok: true, error: nil, reply: [:])
    static func fail(_ e: String?) -> Result { Result(ok: false, error: e, reply: [:]) }
  }

  nonisolated(unsafe) private static var forward: (([String: Any]) -> Void)?
  nonisolated(unsafe) private static var pending: [String: CheckedContinuation<Result, Never>] = [:]
  nonisolated(unsafe) private static var pendingTimeouts: [String: Task<Void, Never>] = [:]

  static func claim(forward f: @escaping ([String: Any]) -> Void) {
    lock.lock(); claimed = true; forward = f; lock.unlock()
  }

  static func release() {
    lock.lock()
    claimed = false; forward = nil
    let waiting = pending; pending = [:]
    let timeouts = pendingTimeouts; pendingTimeouts = [:]
    lock.unlock()
    for t in timeouts.values { t.cancel() }
    for c in waiting.values { c.resume(returning: .fail(L10n.Writes.reloaded)) }
  }

  static func finish(request: String, ok: Bool, error: String?, reply: [String: Any]) {
    lock.lock()
    let c = pending.removeValue(forKey: request)
    let t = pendingTimeouts.removeValue(forKey: request)
    lock.unlock()
    t?.cancel()
    c?.resume(returning: Result(ok: ok, error: error, reply: reply))
  }

  static func perform(_ op: [String: Any], timeout: TimeInterval = 8, direct: () -> Result) async -> Result {
    lock.lock()
    guard claimed, let fwd = forward else {
      let r = direct(); lock.unlock(); return r
    }
    lock.unlock()
    let request = UUID().uuidString
    var m = op; m["request"] = request
    return await withCheckedContinuation { (c: CheckedContinuation<Result, Never>) in
      let timeoutTask = Task {
        try? await Task.sleep(for: .seconds(timeout))
        finish(request: request, ok: false, error: L10n.Writes.noAnswer, reply: [:])
      }
      lock.lock(); pending[request] = c; pendingTimeouts[request] = timeoutTask; lock.unlock()
      fwd(m)
    }
  }

  static func signal(_ op: [String: Any]) {
    lock.lock(); let fwd = claimed ? forward : nil; lock.unlock()
    guard let fwd else { return }
    var m = op; m["request"] = UUID().uuidString
    fwd(m)
  }

  static func query(_ op: [String: Any], timeout: TimeInterval = 3) async -> Result {
    await perform(op, timeout: timeout) { .fail(L10n.Writes.notRunning) }
  }

  static func addTransaction(id: String? = nil, incoming: String? = nil, accountId: String, amountMinor: Int, categoryId: String?, tagIds: [String] = [], note: String?, payee: String? = nil,
                             lat: Double? = nil, lon: Double? = nil, place: String? = nil, pending: Bool = false, date: String? = nil, source: String? = nil,
                             enteredMinor: Int? = nil, enteredCurrency: String? = nil, rate: Double? = nil, bank: KPBankRef? = nil,
                             bankNote: String? = nil, timeout: TimeInterval = 8) async -> Result {
    let id = id?.isEmpty == false ? id! : UUID().uuidString.lowercased()
    var op: [String: Any] = ["op": "addTransaction", "id": id, "account_id": accountId, "amount_minor": amountMinor, "tag_ids": tagIds, "pending": pending]
    if let c = categoryId, !c.isEmpty { op["category_id"] = c }
    if let i = incoming { op["incoming"] = i }
    if let n = note, !n.isEmpty { op["note"] = n }
    if let n = bankNote, !n.isEmpty { op["bank_note"] = n }
    if let p = payee, !p.isEmpty { op["payee"] = p }
    if let p = place, !p.isEmpty { op["place"] = p }
    if let lat, let lon { op["lat"] = lat; op["lon"] = lon }
    if let d = date { op["date"] = d }
    if let s = source, !s.isEmpty { op["source"] = s }
    if let e = enteredMinor, let c = enteredCurrency, !c.isEmpty { op["entered_amount_minor"] = e; op["entered_currency"] = c }
    if let r = rate, r > 0 { op["exchange_rate"] = r }
    if let b = bank, !b.isEmpty {
      if let own = b.own { op["bank_own"] = own }
      if let other = b.other { op["bank_other"] = other }
      if let bal = b.balanceMinor { op["bank_balance"] = bal }
      if let m = b.fxMinor, let c = b.fxCurrency { op["bank_fx_minor"] = m; op["bank_fx_currency"] = c }
    }
    return await perform(op, timeout: timeout) {
      KPStore.addTransaction(id: id, accountId: accountId, amountMinor: amountMinor, categoryId: categoryId, tagIds: tagIds, note: note, payee: payee,
                             lat: lat, lon: lon, place: place, pending: pending, date: date, source: source,
                             enteredMinor: enteredMinor, enteredCurrency: enteredCurrency, rate: rate, bank: bank, bankNote: bankNote) ? .ok : .fail(KPStore.lastError)
    }
  }

  static func deleteTransaction(id: String) async -> Result {
    await perform(["op": "delete", "id": id]) { KPStore.deleteTransaction(id: id) ? .ok : .fail(L10n.Writes.notFound) }
  }

  static func approve(id: String, categoryId: String?, tagIds: [String] = []) async -> Result {
    var op: [String: Any] = ["op": "approve", "id": id]
    if let c = categoryId, !c.isEmpty { op["category_id"] = c }
    if !tagIds.isEmpty { op["tag_ids"] = tagIds }
    return await perform(op) { KPStore.approve(id: id, categoryId: categoryId) ? .ok : .fail(L10n.Writes.notFound) }
  }

  static func updatePlace(id: String, place: String) async -> Result {
    await perform(["op": "updatePlace", "id": id, "place": place]) { KPStore.updatePlace(id: id, place: place) ? .ok : .fail(nil) }
  }
}

extension KPStore {
  static func suggestCategoryNear(lat: Double, lon: Double, place: String? = nil, radiusM: Double = nearRadiusM, timeout: TimeInterval = 3) async -> String? {
    if let id = localSuggestCategoryNear(lat: lat, lon: lon, place: place, radiusM: radiusM) { return id }
    guard KPWrites.isClaimed else { return nil }
    var op: [String: Any] = ["op": "suggest", "lat": lat, "lon": lon]
    if let place, !place.isEmpty { op["place"] = place }
    return await KPWrites.query(op, timeout: timeout).reply["category_id"] as? String
  }

  private static func history(_ reply: [String: Any]) -> PayeeHistory {
    PayeeHistory(categoryId: reply["category_id"] as? String, tagIds: reply["tag_ids"] as? [String] ?? [],
                 place: reply["place"] as? String, lat: reply["lat"] as? Double, lon: reply["lon"] as? Double,
                 variants: reply["variants"] as? Int ?? 0, match: reply["match"] as? String, byAmount: reply["by_amount"] as? String)
  }

  static func payeeHistory(payee: String?, note: String?, timeout: TimeInterval = 3) async -> PayeeHistory {
    if let local = localPayeeHistory(payee: payee, note: note) { return local }
    guard KPWrites.isClaimed else { return .none }
    return history(await KPWrites.query(["op": "payee", "payee": payee ?? "", "note": note ?? ""], timeout: timeout).reply)
  }

  static func paymentContext(accountId: String, amountMinor: Int, payee: String?, note: String? = nil, withinMinutes: Int = 1, timeout: TimeInterval = 3) async -> PaymentContext {
    if let local = localPaymentContext(accountId: accountId, amountMinor: amountMinor, payee: payee, note: note, withinMinutes: withinMinutes) { return local }
    guard KPWrites.isClaimed else { return PaymentContext() }
    let reply = await KPWrites.query(["op": "payment", "payee": payee ?? "", "note": note ?? "", "account_id": accountId,
                                      "amount_minor": amountMinor, "within_minutes": withinMinutes], timeout: timeout).reply
    let twin = (reply["twin"] as? [String: Any]).flatMap { t -> PaymentContext.Twin? in
      (t["id"] as? String).map { .init(id: $0, payee: t["payee"] as? String, place: t["place"] as? String,
                                       categoryId: t["category_id"] as? String, pending: (t["pending"] as? Int ?? 1) == 1) }
    }
    return PaymentContext(history: history(reply), twin: twin)
  }
}

extension KPWrites {
  static func fillIn(id: String, payee: String?, place: String?, categoryId: String?, tagIds: [String] = [],
                     lat: Double? = nil, lon: Double? = nil, confirm: Bool = false, timeout: TimeInterval = 8) async -> Result {
    var op: [String: Any] = ["op": "fillIn", "id": id, "confirm": confirm]
    if let p = payee, !p.isEmpty { op["payee"] = p }
    if let p = place, !p.isEmpty { op["place"] = p }
    if let c = categoryId, !c.isEmpty { op["category_id"] = c }
    if !tagIds.isEmpty { op["tag_ids"] = tagIds }
    if let lat, let lon { op["lat"] = lat; op["lon"] = lon }
    return await perform(op, timeout: timeout) {
      KPStore.fillIn(id: id, payee: payee, place: place, categoryId: categoryId, tagIds: tagIds, lat: lat, lon: lon, confirm: confirm) ? .ok : .fail(L10n.Writes.nothingToFill)
    }
  }
}

enum KPIncoming {
  private static let key = "KPIncoming"
  private static let staleMs: Double = 60_000
  private static let lock = NSLock()
  private static var defaults: UserDefaults? { UserDefaults(suiteName: KP.appGroup) }

  private static func now() -> Double { Date().timeIntervalSince1970 * 1000 }

  static func current() -> [String: Double] {
    lock.lock(); defer { lock.unlock() }
    return prune(defaults?.dictionary(forKey: key) as? [String: Double] ?? [:])
  }

  static func begin(_ token: String) {
    lock.lock(); defer { lock.unlock() }
    var all = prune(defaults?.dictionary(forKey: key) as? [String: Double] ?? [:])
    all[token] = now()
    defaults?.set(all, forKey: key)
  }

  static func end(_ token: String) {
    lock.lock(); defer { lock.unlock() }
    var all = defaults?.dictionary(forKey: key) as? [String: Double] ?? [:]
    guard all.removeValue(forKey: token) != nil else { return }
    defaults?.set(prune(all), forKey: key)
  }

  private static func prune(_ all: [String: Double]) -> [String: Double] {
    let cutoff = now() - staleMs
    let fresh = all.filter { $0.value >= cutoff }
    if fresh.count != all.count { defaults?.set(fresh, forKey: key) }
    return fresh
  }
}
