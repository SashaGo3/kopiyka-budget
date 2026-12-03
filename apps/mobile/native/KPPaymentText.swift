import Foundation

enum KPPaymentText {
  struct Parse: Equatable {
    var amount: Double
    var currency: String?
    var merchant: String?
    var place: String?
    var card: String?
    var date: String?
    var time: String?
    var income: Bool
    var hold: Bool = false
    var text: String
    var sender: String?
    var reference: String?
    var balance: Double?
    var amounts: [Money] = []
    var ownAccount: String? = nil
    var otherAccount: String? = nil
    var exchange: Money? = nil
  }

  enum Outcome: Equatable {
    case payment(Parse)
    case ignored
    case unreadable
  }

  static func parse(title: String?, subtitle: String?, body: String?) -> Parse? {
    if case .payment(let p) = read(title: title, subtitle: subtitle, body: body) { return p }
    return nil
  }

  static func read(notification: String?) -> Outcome {
    guard let whole = clean(notification), !whole.isEmpty else { return .ignored }
    let lines = whole.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    guard let title = lines.first else { return .ignored }
    let subtitle = lines.count >= 3 ? lines[1] : nil
    let body = lines.dropFirst(subtitle == nil ? 1 : 2).joined(separator: "\n")
    return read(title: title, subtitle: subtitle, body: body.isEmpty ? nil : body)
  }

  static func read(title: String?, subtitle: String?, body: String?) -> Outcome {
    let parts = [title, subtitle, body].compactMap { clean($0) }.filter { !$0.isEmpty }
    guard !parts.isEmpty else { return .ignored }
    let whole = parts.joined(separator: "\n")

    var balanceValue: Double? = nil
    var kept: [String] = []
    for line in whole.components(separatedBy: .newlines) {
      let (rest, found) = stripBalance(line.trimmingCharacters(in: .whitespaces))
      if balanceValue == nil { balanceValue = found }
      if !rest.isEmpty { kept.append(rest) }
    }
    let text = kept.joined(separator: "\n")

    guard !isIgnored(text) else { return .ignored }
    let candidates = amounts(in: text)
    guard let money = choose(candidates) else { return looksLikeMoney(text) ? .unreadable : .ignored }

    let lines = text.components(separatedBy: .newlines)
    let labelled = merchant(in: lines) ?? spanishParty(in: text, received: false)
    let fallback = clean(subtitle).flatMap { s in labelled == nil && amount(in: s) == nil && s.rangeOfCharacter(from: .letters) != nil ? s : nil }
    let who = sender(in: lines) ?? spanishParty(in: text, received: true)
    let income = money.sign > 0 || isIncome(text)
    let (shop, city) = splitCity(labelled ?? (income ? who : nil) ?? fallback ?? who)
    let stamp = timestamp(in: lines.filter { first(referenceLine, $0) == nil && first(senderLine, $0) == nil }.joined(separator: "\n"))

    return .payment(Parse(amount: money.value, currency: money.currency, merchant: shop, place: city, card: card(in: lines) ?? issuer(clean(title)),
                 date: stamp?.day, time: stamp?.time, income: income, hold: isHold(text),
                 text: String(text.replacingOccurrences(of: "\n", with: " · ").prefix(300)),
                 sender: who, reference: reference(in: lines), balance: balanceValue, amounts: candidates,
                 ownAccount: ownAccount(in: lines), otherAccount: otherAccount(in: lines),
                 exchange: exchange(in: text, money: money, candidates: candidates)))
  }

  private static let exchangeMarker = re(#"wymian|kantor|currency exchange|exchanged|\bexchange\b|(?-i:\bFX\d|\b[A-Z]{3}/[A-Z]{3}\b)|обмін|конвертац|обмен|cambio de divisa"#, [.caseInsensitive])

  static func exchange(in text: String, money: Money, candidates: [Money]) -> Money? {
    guard let here = money.currency, exchangeMarkerMatches(text) else { return nil }
    return candidates.first { $0.currency != nil && $0.currency != here }
  }

  private static func exchangeMarkerMatches(_ text: String) -> Bool {
    exchangeMarker.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
  }

  struct Money: Equatable { let value: Double; let currency: String?; var sign: Int = 0; var labelled: Bool = false }

  static let symbols: [String: String] = [
    "zł": "PLN", "zl": "PLN", "€": "EUR", "$": "USD", "£": "GBP", "₴": "UAH", "грн": "UAH",
    "¥": "JPY", "₺": "TRY", "₸": "KZT", "kč": "CZK", "kc": "CZK", "лв": "BGN",
    "₹": "INR", "rs": "INR", "฿": "THB", "₩": "KRW", "lei": "RON",
    "euro": "EUR", "euros": "EUR", "dollars": "USD", "złotych": "PLN", "zlotych": "PLN", "гривень": "UAH", "гривні": "UAH",
  ]
  static let codes: Set<String> = [
    "PLN", "EUR", "USD", "GBP", "UAH", "CHF", "CZK", "SEK", "NOK", "DKK", "HUF", "RON", "BGN", "TRY",
    "CAD", "AUD", "NZD", "JPY", "CNY", "KZT", "GEL", "MDL", "RSD", "ISK", "ILS", "AED", "INR", "SGD",
    "HKD", "ZAR", "MXN", "BRL", "THB", "KRW", "PHP", "MYR", "VND", "EGP",
  ]

  private static let digits = #"\d[\d  \u00A0\u202F’',.]*\d|\d"#
  private static let symbolAlternation = #"[€$£₴¥₺₹฿₩]|zł|zl|грн|kč|kc|лв|₸|\b(?i:rs)\.?|\b(?i:lei)\b|\b(?i:euros?)\b|\b(?i:dollars)\b|\b(?i:z[łl]otych)\b|\bгривен[ьі]\b"#
  private static let amountLabels = #"amount|kwota|kwoty|suma|sumy|total|value|warto[śs][ćc]|betrag|importe|cantidad|monto|montant|prezzo|сум[аи]|сумм[аы]|вартість"#

  private static let code = #"(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])"#
  private static let currencyFirst = re(#"(\#(symbolAlternation)|\#(code))\s?(\#(digits))"#)
  private static let currencyLast = re(#"(\#(digits))\s?(\#(symbolAlternation)|\#(code))"#)
  private static let symbolChars = Set("€$£₴¥₺₸₹฿₩")
  private static let bareAmountLabel = re(#"(?:\#(amountLabels))\s*[:=]"#, [.caseInsensitive])
  private static let labelledAmount = re(#"(?:\#(amountLabels))\s*(?:[:=\-–]\s*)?(\#(digits))"#)

  static func amount(in text: String) -> Money? { choose(amounts(in: text)) }

  static func choose(_ found: [Money]) -> Money? {
    guard !found.isEmpty else { return nil }
    return found.first(where: \.labelled) ?? found[0]
  }

  static func amounts(in text: String) -> [Money] {
    struct Candidate { let range: NSRange; let value: Double; var currency: String?; var labelled: Bool; var sign: Int }
    var found: [Candidate] = []
    func add(range: NSRange, raw: String, currency: String?, labelled: Bool, signFrom: Int, glueCheck: Bool = true) {
      var range = range, raw = raw, signFrom = signFrom
      if !wellFormed(raw) {
        guard let tail = wellFormedTail(raw) else { return }
        let cut = (raw as NSString).length - (tail as NSString).length
        range = NSRange(location: range.location + cut, length: (tail as NSString).length)
        if signFrom < range.location { signFrom = range.location }
        raw = tail
      }
      if glueCheck, range.location > 0, let u = UnicodeScalar((text as NSString).character(at: range.location - 1)), CharacterSet.letters.contains(u) { return }
      guard let v = number(raw), v > 0, v < 1e9 else { return }
      let sign = signBefore(text, signFrom)
      if let i = found.firstIndex(where: { NSEqualRanges($0.range, range) }) {
        if let c = currency { found[i].currency = c }
        found[i].labelled = found[i].labelled || labelled
        if found[i].sign == 0 { found[i].sign = sign }
      } else {
        found.append(Candidate(range: range, value: v, currency: currency, labelled: labelled, sign: sign))
      }
    }
    let whole = NSRange(text.startIndex..., in: text)
    for (rx, numberGroup, currencyGroup) in [(currencyFirst, 2, 1), (currencyLast, 1, 2)] {
      for m in rx.matches(in: text, range: whole) {
        guard let n = substring(text, m.range(at: numberGroup)), let c = substring(text, m.range(at: currencyGroup)), let code = currency(c) else { continue }
        add(range: m.range(at: numberGroup), raw: n, currency: code, labelled: false, signFrom: m.range.location, glueCheck: numberGroup == 1)
      }
    }
    for m in labelledAmount.matches(in: text, range: whole) {
      guard let n = substring(text, m.range(at: 1)) else { continue }
      add(range: m.range(at: 1), raw: n, currency: nil, labelled: true, signFrom: m.range(at: 1).location)
    }
    found.sort { $0.range.location < $1.range.location }
    let fallbackCurrency = found.compactMap(\.currency).first
    return found.filter { $0.labelled || $0.currency != nil }
      .map { Money(value: $0.value, currency: $0.currency ?? fallbackCurrency, sign: $0.sign, labelled: $0.labelled) }
  }

  private static let wellFormedAmount = re(#"^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:[.,  \u00A0\u202F’'][0-9]{3})+(?:[.,]\d{1,2})?|\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?)$"#)
  static func wellFormed(_ raw: String) -> Bool {
    let t = raw.trimmingCharacters(in: .whitespaces)
    return wellFormedAmount.firstMatch(in: t, range: NSRange(t.startIndex..., in: t)) != nil
  }
  private static func wellFormedTail(_ raw: String) -> String? {
    let chars = Array(raw)
    for i in chars.indices where i > 0 && chars[i - 1].isWhitespace && chars[i].isNumber {
      let tail = String(chars[i...])
      if wellFormed(tail) { return tail }
    }
    return nil
  }

  static func looksLikeMoney(_ text: String) -> Bool {
    let whole = NSRange(text.startIndex..., in: text)
    if labelledAmount.firstMatch(in: text, range: whole) != nil { return true }
    if bareAmountLabel.firstMatch(in: text, range: whole) != nil { return true }
    for token in text.split(whereSeparator: { !$0.isLetter && !symbolChars.contains($0) }) {
      let t = String(token)
      if symbols[t.lowercased()] != nil { return true }
      if t == t.uppercased(), codes.contains(t) { return true }
    }
    return false
  }

  private static func signBefore(_ text: String, _ location: Int) -> Int {
    let ns = text as NSString
    var i = location - 1
    while i >= 0, let u = UnicodeScalar(ns.character(at: i)), CharacterSet.whitespaces.contains(u) { i -= 1 }
    guard i >= 0, let u = UnicodeScalar(ns.character(at: i)) else { return 0 }
    switch Character(u) {
    case "+": return 1
    case "-", "\u{2212}", "\u{2013}": return -1
    default: return 0
    }
  }

  static func currency(_ token: String) -> String? {
    let t = token.trimmingCharacters(in: CharacterSet(charactersIn: " .")).trimmingCharacters(in: .whitespaces)
    if let mapped = symbols[t.lowercased()] { return mapped }
    let upper = t.uppercased()
    return codes.contains(upper) ? upper : nil
  }

  static func number(_ raw: String) -> Double? {
    var s = raw
    for junk in [" ", "\u{00A0}", "\u{202F}", "\u{2009}", "'", "’"] { s = s.replacingOccurrences(of: junk, with: "") }
    guard !s.isEmpty else { return nil }
    let comma = s.lastIndex(of: ","), dot = s.lastIndex(of: ".")
    var decimal: Character? = nil
    if let c = comma, let d = dot { decimal = c > d ? "," : "." }
    else if let one = comma ?? dot {
      let sep = s[one]
      let tail = s.distance(from: s.index(after: one), to: s.endIndex)
      let before = s.distance(from: s.startIndex, to: one)
      let grouping = s.filter { $0 == sep }.count > 1 || (tail == 3 && before <= 3) || (tail != 1 && tail != 2)
      decimal = grouping ? nil : sep
    }
    guard let d = decimal, let split = s.lastIndex(of: d) else { return Double(s.filter(\.isNumber)) }
    let whole = s[s.startIndex..<split].filter(\.isNumber)
    let pennies = s[s.index(after: split)...].filter(\.isNumber)
    return Double("\(whole.isEmpty ? "0" : whole).\(pennies)")
  }

  private static let merchantLabels = #"place|miejsce|sprzedawca|merchant|shop|sklep|punkt|location|lokalizacja|terminal|odbiorca|comercio|establecimiento|beneficiario|destinatario|м[іи]сце|магазин|продавець|получатель"#
  private static let cardLabels = #"card|karta|kart[ay]|карт[аи]|konto|account|rachunek|tarjeta|cuenta"#
  private static let merchantLine = re(#"(?:\#(merchantLabels))\s*[:=–-]\s*(.+?)\s*$"#, [.caseInsensitive])
  private static let merchantInline = re(#"(?:\bat\b|\bw\b|\bu\b|\bin\b|\bod\b|\ben\b)\s+([\p{L}][\p{L}\p{N} .,&'’\-]{2,60}?)[.;]?\s*$"#, [.caseInsensitive])
  private static let merchantBeforeAmount = re(#"\ben\s+([\p{L}][\p{L}\p{N} .,&'’*\-]{1,60}?)\s+(?:por|de)\s+(?:un\s+importe\s+de\s+)?[+\-]?\s*[\d€$]"#, [.caseInsensitive])
  private static let cardLine = re(#"(?:\#(cardLabels))\s*[:=–-]\s*(.+?)\s*$"#, [.caseInsensitive])
  private static let cardMasked = re(#"(?:[•*·x×]{2,6}|\.{3,6})\s?(\d{4})\b|terminada en (\d{4})\b"#, [.caseInsensitive])
  private static let senderLabels = #"sender|nadawca|nadawcy|p[łl]atnik|payer|from account holder|ordenante|remitente|emisor|відправник|платник|отправитель"#
  private static let senderWords = ["sender", "nadawca", "nadawcy", "platnik", "payer", "ordenante", "remitente", "vidpravnik", "vidpravnyk", "platnyk", "otpravitel"]
  private static let referenceLabels = #"title|tytu[łl]|tytu[łl]em|nazwa|reference|opis|description|concepto|призначення|назва|коментар|наименование"#
  private static let balanceLabels = #"available balance|avail\.? bal|av[lb]l?\.? bal|balance|bal\.|saldo(?:\s+(?:disponible|actual|contable))?(?:\s+es(?:\s+de)?)?|stan konta(?:\s+po\s+transakcji)?|stan rachunku(?:\s+po\s+transakcji)?|dost[ęe]pne [śs]rodki|available funds|available limit|dost[ęe]pny limit|outstanding|dostupno|залишок|доступно|баланс|остаток"#
  private static let otherAccountLine = re(#"(?:(?:konto|rachunek|rachunku|account|acct|cuenta|iban)\s+(?:odbiorcy|nadawcy|recipient|beneficiary|sender|payee|destino|origen|ordenante|beneficiari[oa]|del?\s+(?:ordenante|beneficiari[oa]|destinatari[oa]|remitente))|(?:recipient|beneficiary|sender|payee|payer)(?:'s)?\s+(?:account|acct|iban)|(?:to|from)\s+account|рахунок\s+(?:отримувача|відправника))\s*(?:no\.?|nr\.?|number|n[.º°]?)?\s*[:=]?\s*([A-Z]{0,2}[\d•*·.x ]{2,40}\d{4})"#, [.caseInsensitive])
  private static let senderLine = re(#"(?:\#(senderLabels))\s*[:=–-]\s*(.+?)\s*$"#, [.caseInsensitive])
  private static let referenceLine = re(#"(?:\#(referenceLabels))\s*[:=–-]\s*(.+?)\s*$"#, [.caseInsensitive])
  private static let balanceLine = re(#"(?:\#(balanceLabels))\s*[:=]?\s*[+-]?\s*(\#(digits))\s*(?:\#(symbolAlternation)|\b[A-Z]{3}\b)?\s*[.]?\s*$"#, [.caseInsensitive])
  private static let accountNumber = re(#"(?:account|rachunek|rachunku|konto|konta|koncie|cuenta|рахунок|рахунку|счет)\s*(?:no\.?|nr\.?|number|n[.º°]|№)?\s*[:=]?\s*((?:\d|[•*·]|\.){4,34}\d{2,4})"#, [.caseInsensitive])
  private static let nextLabel = re(#"\s(?:\#(merchantLabels)|\#(cardLabels)|\#(amountLabels)|\#(senderLabels)|\#(referenceLabels)|\#(balanceLabels)|date|data|дата|time|godzina|час)\s*[:=]"#, [.caseInsensitive])

  static func merchant(in lines: [String]) -> String? {
    for l in lines { if let m = first(merchantLine, l) { return tidy(cutAtLabel(m)).flatMap(unwrapMethod) } }
    for l in lines { if let m = first(merchantInline, l), amount(in: m) == nil { return tidy(m).flatMap(unwrapMethod) } }
    for l in lines { if let m = first(merchantBeforeAmount, l), amount(in: m) == nil { return tidy(m).flatMap(unwrapMethod) } }
    return nil
  }

  private static let spanishSentTo = re(#"(?:enviad[oa]|emitid[oa]|realizad[oa]|has\s+enviado|has\s+hecho\s+un\s+bizum|transferencia|bizum)(?:\s+(?:de|por)\s+[+\-]?[\d.,]+\s*(?:€|eur(?:os)?))?\s+a\s+(?:favor\s+de\s+)?([\p{L}][\p{L} .'’\-]{2,60}?)(?=\s+(?:por|con|de|el|concepto)\b|\s*[.;,:(]|\s*$)"#, [.caseInsensitive])
  private static let spanishFrom = re(#"(?:recibid[oa]|has\s+recibido|te\s+ha\s+enviado|te\s+han\s+enviado|devoluci[oó]n|reembolso)(?:\s+(?:un|una)\s+(?:bizum|transferencia|ingreso))?(?:\s+(?:de|por)\s+[+\-]?[\d.,]+\s*(?:€|eur(?:os)?))?\s+de\s+([\p{L}][\p{L} .'’\-]{2,60}?)(?=\s+(?:por|con|de|el|concepto)\b|\s*[.;,:(]|\s*$)"#, [.caseInsensitive])
  static func spanishParty(in text: String, received: Bool) -> String? {
    for l in text.components(separatedBy: .newlines) {
      guard let m = first(received ? spanishFrom : spanishSentTo, l), amount(in: m) == nil else { continue }
      if let t = tidy(m), !["un", "una", "tu", "su", "la", "el"].contains(fold(t)) { return t }
    }
    return nil
  }

  static func ownAccount(in lines: [String]) -> String? {
    last4(card(in: lines))
  }

  static func otherAccount(in lines: [String]) -> String? {
    for l in lines { if let m = first(otherAccountLine, l), let d = last4(m) { return d } }
    return nil
  }

  private static func last4(_ s: String?) -> String? {
    let digits = (s ?? "").filter(\.isNumber)
    return digits.count >= 4 ? String(digits.suffix(4)) : nil
  }

  private static func maskedDigits(_ l: String) -> String? {
    guard let m = cardMasked.firstMatch(in: l, range: NSRange(l.startIndex..., in: l)) else { return nil }
    return substring(l, m.range(at: 1)) ?? substring(l, m.range(at: 2))
  }

  private static let methodWords: Set<String> = [
    "blik", "przelew", "przelewy24", "p24", "payu", "tpay", "dotpay", "paypal", "platnosc", "platnosci",
    "zakup", "zakupy", "karta", "karty", "karta", "internet", "online", "ecommerce", "mobile",
    "apple", "google", "pay", "visa", "mastercard", "payment", "transfer", "oplata", "web",
  ]

  static func unwrapMethod(_ name: String) -> String? {
    guard let colon = name.firstIndex(of: ":") else { return name }
    let head = String(name[name.startIndex..<colon])
    let tail = String(name[name.index(after: colon)...]).trimmingCharacters(in: .whitespaces)
    let words = fold(head).components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }
    guard !words.isEmpty, words.allSatisfy({ methodWords.contains($0) }), tail.count >= 3 else { return name }
    return unwrapMethod(tail) ?? tail
  }

  static func card(in lines: [String]) -> String? {
    let mine = lines.filter { !mentionsSender($0) && !mentionsOtherParty($0) }
    for l in mine { if let m = first(cardLine, l) { return tidy(cutAtLabel(m)) } }
    for l in mine { if let m = first(accountNumber, l) { return masked(m) } }
    for l in mine { if let m = maskedDigits(l) { return "••\(m)" } }
    return nil
  }

  static func sender(in lines: [String]) -> String? {
    for l in lines { if let m = first(senderLine, l), let name = tidy(cutAtLabel(m)) { return name } }
    return nil
  }

  static func reference(in lines: [String]) -> String? {
    for l in lines { if let m = first(referenceLine, l) { return tidy(cutAtLabel(m)) } }
    return nil
  }

  static func stripBalance(_ line: String) -> (rest: String, balance: Double?) {
    guard let m = balanceLine.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)),
          let value = substring(line, m.range(at: 1)).flatMap(number) else { return (line, nil) }
    let rest = (line as NSString).replacingCharacters(in: m.range, with: " ").trimmingCharacters(in: .whitespaces)
    return (rest, value)
  }

  private static func masked(_ s: String) -> String? {
    let digits = s.filter(\.isNumber)
    return digits.count >= 4 ? "••\(digits.suffix(4))" : tidy(s)
  }

  private static func mentionsSender(_ line: String) -> Bool {
    let f = fold(line)
    return senderWords.contains { f.contains($0) }
  }

  private static func mentionsOtherParty(_ line: String) -> Bool {
    otherAccountLine.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) != nil
  }

  private static func cutAtLabel(_ s: String) -> String {
    guard let m = nextLabel.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)), let r = Range(m.range, in: s) else { return s }
    return String(s[s.startIndex..<r.lowerBound])
  }

  private static let notACard = ["authorization", "authorisation", "autoryzacja", "transaction", "transakcja", "payment", "platnosc", "purchase", "zakup", "operacja", "operation", "alert", "powiadomienie"]

  static func issuer(_ title: String?) -> String? {
    guard let t = title?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
    let f = fold(t)
    guard t.split(separator: " ").count <= 5, !notACard.contains(where: { f.contains($0) }), amount(in: t) == nil, t.rangeOfCharacter(from: .letters) != nil else { return nil }
    return t
  }

  static func sameMerchant(_ a: String?, _ b: String?) -> Bool {
    func key(_ s: String?) -> String? {
      let k = fold(s ?? "").filter { $0.isLetter || $0.isNumber }
      return k.count >= 3 ? String(k.prefix(12)) : nil
    }
    guard let x = key(a), let y = key(b) else { return true }
    return x.hasPrefix(y) || y.hasPrefix(x)
  }

  static func splitCity(_ merchant: String?) -> (String?, String?) {
    guard let m = merchant, let comma = m.lastIndex(of: ",") else { return (merchant, nil) }
    let head = String(m[m.startIndex..<comma]).trimmingCharacters(in: .whitespaces)
    let tail = String(m[m.index(after: comma)...]).trimmingCharacters(in: .whitespaces)
    let words = tail.split(separator: " ")
    guard !head.isEmpty, !tail.isEmpty, words.count <= 3, tail == tail.uppercased(), tail.rangeOfCharacter(from: .letters) != nil else { return (m, nil) }
    return (head, tail)
  }

  private static let stamp = re(#"(20\d{2})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?"#)
  private static let stampDMY = re(#"(?<!\d)(\d{2})[./](\d{2})[./](20\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?"#)

  static func timestamp(in text: String) -> (day: String, time: String?)? {
    let whole = NSRange(text.startIndex..., in: text)
    func time(_ m: NSTextCheckingResult, _ h: Int) -> String? {
      guard let hh = substring(text, m.range(at: h)), let mm = substring(text, m.range(at: h + 1)) else { return nil }
      return "\(hh):\(mm):\(substring(text, m.range(at: h + 2)) ?? "00")"
    }
    if let m = stamp.firstMatch(in: text, range: whole), let y = substring(text, m.range(at: 1)), let mo = substring(text, m.range(at: 2)), let d = substring(text, m.range(at: 3)) {
      return ("\(y)-\(mo)-\(d)", time(m, 4))
    }
    if let m = stampDMY.firstMatch(in: text, range: whole), let d = substring(text, m.range(at: 1)), let mo = substring(text, m.range(at: 2)), let y = substring(text, m.range(at: 3)), (Int(mo) ?? 13) <= 12 {
      return ("\(y)-\(mo)-\(d)", time(m, 4))
    }
    return nil
  }

  static func dayValue(_ day: String) -> Date { dayParser.date(from: day) ?? Date() }

  static func isPlausibleDay(_ day: String, now: Date = Date()) -> Bool {
    guard let d = dayParser.date(from: day) else { return false }
    let delta = d.timeIntervalSince(now)
    return delta < 86_400 && delta > -30 * 86_400
  }

  private static let incomeWords = ["refund", "refunded", "zwrot", "wpływ", "wplyw", "wpłat", "wplat", "uznanie", "przelew przychodz", "credited", "credit to", "received", "deposit",
                                    "salary", "wynagrodzenie", "odsetki", "interest paid",
                                    "abono", "ingreso", "recibido", "recibida", "te ha enviado", "te han enviado", "devolucion", "reembolso", "nomina",
                                    "повернення", "зарахування", "поповнення", "надходження", "зарплат", "возврат"]
  private static let ignoreWords = ["declined", "rejected", "odrzucon", "nieudan", "nie udalo sie", "nie udało się", "failed", "insufficient",
                                    "vidmova", "відмова", "недостатньо", "nedostatno", "brak środk", "brak srodk", "anulowan", "cancelled", "canceled", "reversal", "відхилен", "скасован",
                                    "kod blik", "blik code", "one-time code", "one-time password", "verification code", "security code", "kod weryfikacyjny", "jednorazowy kod", "haslo jednorazowe", "kod autoryzacyjn", "kod sms",
                                    "одноразов", "код підтвердж", "код подтвержд",
                                    "denegad", "rechazad", "no se ha podido", "saldo insuficiente", "fondos insuficientes", "codigo de verificacion", "codigo de seguridad", "clave de un solo uso", "anulad",
                                    "se cargara", "se cobrara", "proximo recibo", "proximo cargo", "recordatorio",
                                    "kurs walut", "kursy walut", "exchange rate", "fx rate", "currency rate", "notowania",
                                    "card is ready", "karta jest gotowa", "card activated", "karta aktywowana", "your new card", "nowa karta", "zmiana pin", "pin changed",
                                    "zalogowano", "logowanie", "new sign-in", "new login",
                                    "zostanie pobran", "zostanie obciążon", "zostanie obciazon", "will be charged", "will be debited", "will be taken",
                                    "upcoming payment", "nadchodząc", "nadchodzac", "przypomnienie", "reminder",
                                    "due", "termin spłaty", "termin splaty", "statement", "wyciąg", "wyciag"]

  private static let balanceWords = ["saldo", "balance", "available funds", "dostępne środki", "dostepne srodki", "залишок", "баланс"]

  private static let holdReleasedWords = ["zwrot blokady", "zwolnienie blokady", "blokada zwolniona", "odblokowan",
                                          "hold released", "authorisation released", "authorization released", "hold expired", "unblocked"]

  private static let holdWords = ["blocked balance", "blocked amount", "amount blocked", "blokada srodkow", "blokada środków",
                                  "kwota blokady", "zablokowano", "zablokowana kwota", "blokada na karcie", "blokada kwoty",
                                  "authorisation hold", "authorization hold", "card authorisation", "card authorization",
                                  "retencion", "preautorizacion", "autorizacion pendiente",
                                  "заблокован", "блокування", "блокировка"]

  private static let debitWords = ["debited", "withdrawn", "withdrawal", "spent", "deducted", "charged", "purchase", "paid",
                                   "obciążen", "obciazen", "wypłat", "wyplat", "płatność", "platnosc", "zapłat", "zaplat",
                                   "compra", "pago", "has pagado", "cargo", "enviado", "enviada", "has enviado", "emitida", "reintegro", "retirada", "recibo domiciliado", "domiciliacion",
                                   "списання", "оплата", "сплата", "покупка"]

  static func direction(_ text: String) -> Int {
    let f = fold(text)
    let credit = incomeWords.compactMap { f.range(of: fold($0))?.lowerBound }.min()
    let debit = debitWords.compactMap { f.range(of: fold($0))?.lowerBound }.min()
    switch (credit, debit) {
    case (nil, _): return debit == nil ? 0 : -1
    case (_, nil): return 1
    case (let c?, let d?): return c < d ? 1 : -1
    }
  }

  static func isIncome(_ text: String) -> Bool { direction(text) > 0 }
  static func isHold(_ text: String) -> Bool {
    let f = fold(text)
    if holdReleasedWords.contains(where: { f.contains(fold($0)) }) { return false }
    return holdWords.contains { f.contains(fold($0)) }
  }

  static func isIgnored(_ text: String) -> Bool {
    let f = fold(text)
    if holdReleasedWords.contains(where: { f.contains(fold($0)) }) { return true }
    if ignoreWords.contains(where: { f.contains(fold($0)) }) { return true }
    if isHold(text) { return false }
    return balanceWords.contains { f.contains(fold($0)) }
  }

  private static let dayParser: DateFormatter = {
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone.current; f.dateFormat = "yyyy-MM-dd"; return f
  }()

  static func fold(_ s: String) -> String {
    s.decomposedStringWithCompatibilityMapping.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()
  }

  private static func re(_ pattern: String, _ options: NSRegularExpression.Options = []) -> NSRegularExpression {
    try! NSRegularExpression(pattern: pattern, options: options)
  }
  private static func substring(_ s: String, _ r: NSRange) -> String? { Range(r, in: s).map { String(s[$0]) } }
  private static func first(_ rx: NSRegularExpression, _ s: String) -> String? {
    rx.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)).flatMap { substring(s, $0.range(at: 1)) }
  }
  private static func clean(_ s: String?) -> String? {
    guard let s else { return nil }
    let t = s.replacingOccurrences(of: #"[ \t\u{00A0}]+"#, with: " ", options: .regularExpression)
      .replacingOccurrences(of: #"\n{2,}"#, with: "\n", options: .regularExpression)
      .trimmingCharacters(in: .whitespacesAndNewlines)
    return t.isEmpty ? nil : t
  }
  private static func tidy(_ s: String) -> String? {
    let t = s.trimmingCharacters(in: CharacterSet(charactersIn: " .,;:-–\t")).trimmingCharacters(in: .whitespacesAndNewlines)
    return t.count >= 2 && t.rangeOfCharacter(from: .letters) != nil ? String(t.prefix(80)) : nil
  }
}
