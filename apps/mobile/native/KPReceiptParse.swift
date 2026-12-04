import Foundation

enum KPReceiptText {
  struct Item: Codable, Equatable { let name: String; let price: Double }
  struct Parse: Codable {
    var merchant: String
    var total: Double
    var currency: String?
    var date: String?
    var items: [Item]
    var paid: Double?
    var category_id: String?
    var category_name: String?
    var summary: String
    var method: String
    var text: String
    var address: String? = nil
  }

  static let price = try! NSRegularExpression(pattern: #"(-?\d{1,6}[.,]\d{2})(?![\d])"#)
  static let totalWords = ["suma pln", "do zapłaty", "do zaplaty", "total", "suma", "razem", "сума", "до сплати", "разом", "summe", "gesamt", "amount due", "to pay", "итого", "всего", "totale", "importe"]
  static let discountWords = ["opust", "rabat", "upust", "znizka", "obnizka", "discount", "знижка", "скидка"]
  static let negativePrice = try! NSRegularExpression(pattern: #"(?:^|\s)-\s?\d{1,6}[.,]\d{2}[A-Ga-g]?\.?\s*$"#)
  static func isDiscount(_ raw: String) -> Bool {
    discountWords.contains(where: fold(raw).contains) || negativePrice.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)) != nil
  }
  static func discounted(_ items: inout [Item], by amount: Double) {
    guard let last = items.last, amount > 0, last.price - amount > 0.004 else { return }
    items[items.count - 1] = Item(name: last.name, price: ((last.price - amount) * 100).rounded() / 100)
  }
  static func foldDiscounts(_ items: [Item]) -> [Item] {
    var out: [Item] = []
    for it in items {
      if isDiscount(it.name) || it.price < 0 { discounted(&out, by: abs(it.price)) } else { out.append(it) }
    }
    return out
  }
  static let skipWords = ["opust", "upust", "znizka", "obnizka", "podatek", "vat", "ptu", "tax", "change", "reszta", "здача", "gotówka", "gotowka", "karta", "card", "cash", "subtotal", "rabat", "discount", "sprzedaż", "sprzedaz", "opodatk", "nip", "paragon", "fiskalny", "kasa", "kasjer", "rozliczenie", "płatno", "platno"]

  static func numbers(_ s: String) -> [Double] {
    price.matches(in: s, range: NSRange(s.startIndex..., in: s)).compactMap { m in Range(m.range(at: 1), in: s).flatMap { Double(s[$0].replacingOccurrences(of: ",", with: ".")) } }
  }
  static func fold(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased() }

  static func isFiscal(_ lines: [String]) -> Bool { lines.contains { isHeader(key($0)) } }
  static let gluedDiscount = try! NSRegularExpression(pattern: #"^(.*\d[.,]\d{2}[A-Ga-g]?)\s+(-\s?\d{1,6}[.,]\d{2}[A-Ga-g]?\.?)\s*$"#)
  static func unglue(_ lines: [String]) -> [String] {
    lines.flatMap { l -> [String] in
      guard let m = gluedDiscount.firstMatch(in: l, range: NSRange(l.startIndex..., in: l)),
            let a = Range(m.range(at: 1), in: l), let b = Range(m.range(at: 2), in: l),
            let price = trailingPrice(String(l[a])), price > 0 else { return [l] }
      return [String(l[a]), String(l[b])]
    }
  }
  static func itemName(_ raw: String) -> String {
    if let m = quantity.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)), let r = Range(m.range, in: raw) { return String(raw[..<r.lowerBound]).trimmingCharacters(in: .whitespaces) }
    return raw.replacingOccurrences(of: #"\s*-?\d{1,6}[.,]\d{2}.*$"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
  }
  static func isHeader(_ low: String) -> Bool { low.contains("paragon fiskalny") || low.contains("niefiskalny") }

  static func key(_ s: String) -> String {
    fold(s).replacingOccurrences(of: #"[:\s]+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
  }

  static let quantity = try! NSRegularExpression(pattern: #"(^|\s)[\dIl]+(?:[.,]\d+)?\s*(?:sz\p{L}?|kg|x|×|\*)|(^|\s)\d+[.,]\d+\s?[^\s\d.,]\s?(?=\d)|\s+x\s*\d"#, options: [.caseInsensitive])

  static func fiscal(lines raw: [String]) -> Parse? {
    let lines = unglue(raw)
    let low = lines.map(key)
    guard let head = low.firstIndex(where: isHeader) else { return nil }
    let endMarkers = ["sprzedaz", "sp.op", "sp. op", "ptu ", "kwota ptu", "suma", "razem", "opakowania", "kaucja", "do zaplaty", "rozliczenie"]
    var end = lines.count
    for i in (head + 1)..<lines.count where endMarkers.contains(where: { low[i].hasPrefix($0) || low[i].contains(" \($0)") }) { end = i; break }
    var items: [Item] = []
    var pendingName: String? = nil
    var awaitingDiscount = false
    for i in (head + 1)..<end {
      let raw = lines[i].trimmingCharacters(in: .whitespaces)
      let nums = numbers(raw)
      if isDiscount(raw) || awaitingDiscount && !nums.isEmpty && raw.rangeOfCharacter(from: .letters.subtracting(CharacterSet(charactersIn: "ABCDEFGabcdefg"))) == nil {
        awaitingDiscount = false
        if let v = nums.last { discounted(&items, by: abs(v)) } else { awaitingDiscount = true }
        pendingName = nil
        continue
      }
      if nums.isEmpty {
        if raw.rangeOfCharacter(from: .letters) != nil, !isHeader(low[i]) { pendingName = pendingName.map { "\($0) \(raw)" } ?? raw }
        continue
      }
      var name: String
      if let m = quantity.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)), let r = Range(m.range, in: raw) { name = String(raw[..<r.lowerBound]) }
      else { name = raw.replacingOccurrences(of: #"\s*-?\d{1,6}[.,]\d{2}.*$"#, with: "", options: .regularExpression) }
      name = name.replacingOccurrences(of: #"[\s-][A-G]$"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
      if name.rangeOfCharacter(from: .letters) == nil || name.count < 2 { name = pendingName ?? name }
      else if let p = pendingName, name.count < 4 { name = "\(p) \(name)" }
      pendingName = nil
      guard let price = trailingPrice(raw) ?? lineTotal(raw) ?? nums.last, price > 0, name.rangeOfCharacter(from: .letters) != nil else { continue }
      items.append(Item(name: prettyName(name), price: price))
    }
    func value(near label: String) -> Double? {
      guard let i = low.firstIndex(where: { $0.contains(label) && !$0.contains("suma ptu") }) else { return nil }
      let own = numbers(lines[i].replacingOccurrences(of: #"(?i)ptu\s*[a-z]\s*\d+%"#, with: "", options: .regularExpression))
      if let v = own.last, v > 0 { return v }
      for j in [i + 1, i - 1] where j >= 0 && j < lines.count { if let v = numbers(lines[j]).last, v > 0, !low[j].contains("ptu") || low[j].contains("suma ptu") { return v } }
      return nil
    }
    var total = value(near: "suma pln")
    let paid = value(near: "do zaplaty") ?? lines.lazy.compactMap { l -> Double? in fold(l).contains("pln") && !fold(l).contains("suma") ? numbers(l).last : nil }.first
    if total == nil { total = paid }
    if total == nil, !items.isEmpty { total = items.reduce(0) { $0 + $1.price } }
    guard let t = total, t > 0 else { return nil }
    return Parse(merchant: merchantName(in: Array(lines.prefix(head))), total: t, currency: "PLN", date: date(in: lines), items: items,
                 paid: paid.flatMap { $0 - t > 0.004 ? $0 : nil }, category_id: nil, category_name: nil, summary: "", method: "fiscal", text: "")
  }

  static func merchantName(in header: [String]) -> String {
    let segments = header.flatMap { $0.components(separatedBy: "  ") }.map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.rangeOfCharacter(from: .letters) != nil }
    if let quoted = segments.lazy.compactMap({ seg -> String? in
      guard let m = seg.range(of: #"["„“]([^"”“]+)["”“]"#, options: .regularExpression) else { return nil }
      return String(seg[m]).trimmingCharacters(in: CharacterSet(charactersIn: "\"„”“"))
    }).first { return cleanMerchant(quoted) }
    if let shop = segments.first(where: { fold($0).hasPrefix("sklep ") }) { return cleanMerchant(shop) }
    let bad = ["nip", "ul.", "ul ", "nr", ":", "tel", "www", "http", "regon", "kasa", "paragon", "fiskalny"]
    let plain = segments.first { seg in
      let f = fold(seg)
      return !bad.contains(where: { f.contains($0) }) && seg.range(of: #"^\d{2}-\d{3}"#, options: .regularExpression) == nil && numbers(seg).isEmpty
    }
    return cleanMerchant(plain ?? "Receipt")
  }

  static func fixCase(_ s: String) -> String {
    s.replacingOccurrences(of: #"(?<=\p{L})L(?=\p{Ll})"#, with: "l", options: .regularExpression)
      .replacingOccurrences(of: #"(?<=\p{L})Ł(?=\p{Ll})"#, with: "ł", options: .regularExpression)
      .replacingOccurrences(of: #"(?<=\p{Ll})I(?=\p{Ll})"#, with: "l", options: .regularExpression)
  }

  static func prettyName(_ s: String) -> String {
    let t = fixCase(s.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: #"^\d{5,}\s+(?=\p{L})"#, with: "", options: .regularExpression))
      .replacingOccurrences(of: #"(?<=\s)\|(?=\s)"#, with: "I", options: .regularExpression)
    let upper = t.unicodeScalars.filter { CharacterSet.uppercaseLetters.contains($0) }.count
    let lower = t.unicodeScalars.filter { CharacterSet.lowercaseLetters.contains($0) }.count
    guard upper >= 3, upper >= lower * 3 else { return t.first.map { String($0).uppercased() + t.dropFirst() } ?? t }
    return t.lowercased().split(separator: " ").map { w in w.first.map { String($0).uppercased() + w.dropFirst() } ?? "" }.joined(separator: " ")
  }

  static func cleanMerchant(_ s: String) -> String {
    var t = s.replacingOccurrences(of: "\"", with: "").replacingOccurrences(of: "„", with: "").replacingOccurrences(of: "”", with: "")
    t = t.replacingOccurrences(of: #"(?i)^(sklep|shop|store|market)\s+"#, with: "", options: .regularExpression)
    t = t.split(separator: " ").filter { $0.rangeOfCharacter(from: .decimalDigits) == nil }.joined(separator: " ")
    t = fixCase(t.trimmingCharacters(in: .whitespacesAndNewlines))
    if t.count > 3, t == t.uppercased() { t = t.capitalized }
    return t.isEmpty ? "Receipt" : t
  }

  static func heuristic(lines raw: [String]) -> Parse {
    let lines = unglue(raw)
    let lower = lines.map(fold)
    var total: Double = 0
    for (i, l) in lower.enumerated() where totalWords.contains(where: { l.contains($0) }) {
      let candidates = numbers(lines[i]) + (i + 1 < lines.count ? numbers(lines[i + 1]) : [])
      if let m = candidates.max(), m > total { total = m }
    }
    if total == 0 { total = lines.flatMap(numbers).max() ?? 0 }
    var items: [Item] = []
    for (i, l) in lines.enumerated() {
      let low = lower[i]
      if totalWords.contains(where: { low.contains($0) }) { continue }
      if isDiscount(l) { if let v = numbers(l).last { discounted(&items, by: abs(v)) }; continue }
      if skipWords.contains(where: { low.contains($0) }) { continue }
      guard let p = trailingPrice(l) ?? lineTotal(l) ?? numbers(l).last, p > 0, p <= total || total == 0 else { continue }
      let name = itemName(l)
      if name.count >= 3, name.rangeOfCharacter(from: .letters) != nil { items.append(Item(name: prettyName(name), price: p)) }
    }
    let merchant = lines.first { l in l.count >= 3 && l.rangeOfCharacter(from: .letters) != nil && numbers(l).isEmpty && !skipWords.contains(where: { fold(l).contains($0) }) } ?? "Receipt"
    let all = lower.joined(separator: "\n")
    let currency: String? = all.contains("zł") || all.contains("zl ") || all.contains(" pln") ? "PLN" : all.contains("€") || all.contains(" eur") ? "EUR" : all.contains("₴") || all.contains("грн") || all.contains(" uah") ? "UAH" : all.contains("$") || all.contains(" usd") ? "USD" : all.contains("£") || all.contains(" gbp") ? "GBP" : nil
    return Parse(merchant: cleanMerchant(merchant), total: total, currency: currency, date: date(in: lines), items: Array(items.prefix(30)), paid: nil,
                 category_id: nil, category_name: nil, summary: "", method: "keywords", text: "")
  }

  static func address(in lines: [String]) -> String? {
    let street = try! NSRegularExpression(pattern: #"^(ul|al|pl|os|ulica|aleja|вул|вулиця|просп|пр-т|пл|str|straße|strasse|st)\.?\s*\p{L}"#, options: [.caseInsensitive])
    let postal = try! NSRegularExpression(pattern: #"(^|\s)(\d{2}-\d{3}|\d{5})\s+\p{L}{2,}"#)
    let stops = ["nip", "regon", "tel", "paragon", "fiskal", "фіскальн", "чек", "kasa", "суми", "suma", "razem", "www", "@"]
    let bare = try! NSRegularExpression(pattern: #"^\p{L}[\p{L}.' -]{2,}\s\d{1,4}[a-zA-Z]?(/\d{1,4}[a-zA-Z]?)?$"#)
    let head = Array(lines.prefix(14)).flatMap { $0.components(separatedBy: "  ") }
      .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    var found: [String] = []
    for (i, line) in head.enumerated() {
      let low = fold(line)
      if stops.contains(where: { low.contains($0) }) || !numbers(line).isEmpty && !low.contains("ul") { if !found.isEmpty { break } else { continue } }
      let range = NSRange(line.startIndex..., in: line)
      let isPostal = postal.firstMatch(in: line, range: range) != nil
      if street.firstMatch(in: line, range: range) != nil || isPostal {
        if found.isEmpty, isPostal, i > 0, bare.firstMatch(in: head[i - 1], range: NSRange(head[i - 1].startIndex..., in: head[i - 1])) != nil,
           !stops.contains(where: { fold(head[i - 1]).contains($0) }) { found.append(fixCase(head[i - 1])) }
        found.append(fixCase(line).replacingOccurrences(of: #"^(\p{L}{1,4})\.(?=\p{L})"#, with: "$1. ", options: .regularExpression))
        if found.count >= 2 { break }
      } else if !found.isEmpty { break }
    }
    return found.isEmpty ? nil : found.joined(separator: ", ")
  }

  static let quantityTimesPrice = try! NSRegularExpression(pattern: #"(?<![\d.,\p{L}])(\d{1,4}(?:[.,]\d{3}|[.,]\d{1,2}(?=\s*(?:kg|g|sz\p{L}?|шт|pcs|l)))?)\s*(?:kg|g|sz\p{L}?|шт|pcs|l)?\.?\s*(?:[*x×+#]|\s)\s*(\d{1,6}[.,]\d{2})(?!\d)"#, options: [.caseInsensitive])
  static let trailing = try! NSRegularExpression(pattern: #"(?<![\d.,])(\d{1,6}[.,]\d{2})[0-9\p{L}]?\.?\s*$"#)
  static func trailingPrice(_ line: String) -> Double? {
    guard let m = trailing.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)),
          let r = Range(m.range(at: 1), in: line) else { return nil }
    return Double(line[r].replacingOccurrences(of: ",", with: "."))
  }

  static let leadingQuantity = try! NSRegularExpression(pattern: #"^\s*\d{1,3}\s+\p{L}"#)

  static func lineTotal(_ line: String) -> Double? {
    if leadingQuantity.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) != nil { return nil }
    guard let m = quantityTimesPrice.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)),
          let q = Range(m.range(at: 1), in: line).flatMap({ Double(line[$0].replacingOccurrences(of: ",", with: ".")) }),
          let u = Range(m.range(at: 2), in: line).flatMap({ Double(line[$0].replacingOccurrences(of: ",", with: ".")) }),
          q > 0, u > 0 else { return nil }
    return (q * u * 100).rounded() / 100
  }

  static func reconcile(_ items: [Item], lines: [String]) -> [Item] {
    items.map { item in
      let name = fold(item.name).trimmingCharacters(in: .whitespaces)
      let first = name.split(separator: " ").first.map(String.init) ?? ""
      let line = lines.first(where: { name.count >= 3 && fold(fixCase($0)).hasPrefix(name) })
        ?? lines.first(where: { first.count >= 3 && fold(fixCase($0)).hasPrefix(first) && numbers($0).contains(where: { abs($0 - item.price) < 0.005 }) })
      guard let line, let total = lineTotal(line) ?? trailingPrice(line), abs(total - item.price) > 0.004 else { return item }
      return Item(name: item.name, price: total)
    }
  }

  static func date(in lines: [String]) -> String? {
    let dmy = try! NSRegularExpression(pattern: #"(?<!\d)(\d{2})[./-](\d{2})[./-](20\d{2})(?!\d)"#)
    let ymd = try! NSRegularExpression(pattern: #"(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)"#)
    for l in lines {
      let r = NSRange(l.startIndex..., in: l)
      if let m = ymd.firstMatch(in: l, range: r) { return (1...3).compactMap { Range(m.range(at: $0), in: l).map { String(l[$0]) } }.joined(separator: "-") }
      if let m = dmy.firstMatch(in: l, range: r), let d = Range(m.range(at: 1), in: l), let mo = Range(m.range(at: 2), in: l), let y = Range(m.range(at: 3), in: l), Int(l[mo])! <= 12 {
        return "\(l[y])-\(l[mo])-\(l[d])"
      }
    }
    return nil
  }

  static func summary(_ p: Parse) -> String {
    let cur = p.currency ?? ""
    let fmt: (Double) -> String = { String(format: "%.2f", $0) }
    var parts: [String] = [p.merchant]
    if !p.items.isEmpty {
      let shown = p.items.prefix(8).map { "\($0.name) \(fmt($0.price))" }.joined(separator: ", ")
      parts.append("\(p.items.count) item\(p.items.count == 1 ? "" : "s"): \(shown)\(p.items.count > 8 ? " …" : "")")
    }
    parts.append("total \(fmt(p.total))\(cur.isEmpty ? "" : " \(cur)")")
    if let paid = p.paid { parts.append("paid \(fmt(paid))") }
    return parts.joined(separator: " · ")
  }
}
