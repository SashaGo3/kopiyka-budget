import Foundation
import CoreImage
import CoreImage.CIFilterBuiltins
import Vision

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

  struct Box {
    let text: String
    let topLeft: CGPoint, topRight: CGPoint, bottomLeft: CGPoint, bottomRight: CGPoint
    var mid: CGPoint { CGPoint(x: (topLeft.x + topRight.x + bottomLeft.x + bottomRight.x) / 4, y: (topLeft.y + topRight.y + bottomLeft.y + bottomRight.y) / 4) }
    var height: CGFloat { (abs(topLeft.y - bottomLeft.y) + abs(topRight.y - bottomRight.y)) / 2 }
    var width: CGFloat { abs((topRight.x + bottomRight.x) / 2 - (topLeft.x + bottomLeft.x) / 2) }
    var minX: CGFloat { min(topLeft.x, bottomLeft.x) }
    var slope: CGFloat? {
      let w = (topRight.x + bottomRight.x) / 2 - (topLeft.x + bottomLeft.x) / 2
      guard w > 0 else { return nil }
      return ((topRight.y + bottomRight.y) / 2 - (topLeft.y + bottomLeft.y) / 2) / w
    }
  }

  static func median(_ xs: [CGFloat]) -> CGFloat? {
    let s = xs.sorted()
    return s.isEmpty ? nil : s[s.count / 2]
  }

  static func upright(_ boxes: [Box], size: CGSize) -> [Box] {
    let w = max(size.width, 1), h = max(size.height, 1)
    func angle(_ b: Box) -> CGFloat {
      let dy: CGFloat = (b.topRight.y - b.topLeft.y) * h
      let dx: CGFloat = (b.topRight.x - b.topLeft.x) * w
      return atan2(dy, dx)
    }
    let angles = boxes.filter { $0.text.count >= 4 }.map(angle)
    guard let a = median(angles), abs(a) > .pi / 9 else { return boxes }
    let c = cos(a), s = sin(a)
    let nw = abs(w * c) + abs(h * s), nh = abs(w * s) + abs(h * c)
    func turn(_ p: CGPoint) -> CGPoint {
      let x: CGFloat = p.x * w, y: CGFloat = p.y * h
      return CGPoint(x: (x * c + y * s) / nw, y: (y * c - x * s) / nh)
    }
    return boxes.map { Box(text: $0.text, topLeft: turn($0.topLeft), topRight: turn($0.topRight), bottomLeft: turn($0.bottomLeft), bottomRight: turn($0.bottomRight)) }
  }

  static func rows(_ input: [Box], size: CGSize = CGSize(width: 1, height: 1)) -> [String] {
    let boxes = upright(input, size: size)
    let tilt = median(boxes.filter { $0.width > $0.height * 4 }.compactMap(\.slope)) ?? 0
    let level: (Box) -> CGFloat = { b in b.mid.y - tilt * b.mid.x }
    var grouped: [[Box]] = []
    for b in boxes.sorted(by: { level($0) > level($1) }) {
      if let first = grouped.last?.first, abs(level(first) - level(b)) < max(first.height, b.height) * 0.6 { grouped[grouped.count - 1].append(b) }
      else { grouped.append([b]) }
    }
    let text = grouped.map { $0.sorted { $0.minX < $1.minX }.map(\.text).joined(separator: "  ") }
    let fiscalText = isFiscal(text)
    let aligned = columns(boxes, level: level)
    func miss(_ lines: [String]) -> Double {
      guard let p = fiscalText ? fiscal(lines: lines) : heuristic(lines: lines), p.total > 0, !p.items.isEmpty else { return .infinity }
      return abs(foldDiscounts(reconcile(p.items, lines: lines)).reduce(0) { $0 + $1.price } - p.total)
    }
    return fiscalText ? (miss(aligned) <= miss(text) ? aligned : text) : (miss(aligned) < miss(text) ? aligned : text)
  }

  static func boxes(_ obs: [RecognizedTextObservation]) -> [Box] {
    obs.compactMap { o in
      guard let t = o.topCandidates(1).first?.string.trimmingCharacters(in: .whitespaces), !t.isEmpty else { return nil }
      return Box(text: t, topLeft: o.topLeft.cgPoint, topRight: o.topRight.cgPoint, bottomLeft: o.bottomLeft.cgPoint, bottomRight: o.bottomRight.cgPoint)
    }
  }

  static func recognize(_ cg: CGImage) async throws -> [String] {
    var req = RecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    req.automaticallyDetectsLanguage = true
    let whole = rows(boxes(try await req.perform(on: cg)), size: CGSize(width: cg.width, height: cg.height))
    guard let crop = receiptCrop(cg), let obs = try? await req.perform(on: crop) else { return whole }
    let close = rows(boxes(obs), size: CGSize(width: crop.width, height: crop.height))
    return better(close, than: whole) ? close : whole
  }

  static func better(_ a: [String], than b: [String]) -> Bool {
    func score(_ lines: [String]) -> Int {
      let priced = lines.filter { !numbers($0).isEmpty }.count
      let fits = (isFiscal(lines) ? fiscal(lines: lines) : nil).map { p in abs(p.items.reduce(0) { $0 + $1.price } - p.total) < 0.02 && !p.items.isEmpty } ?? false
      return priced + (fits ? 1000 : 0)
    }
    return score(a) >= score(b)
  }


  static func receiptCrop(_ cg: CGImage) -> CGImage? {
    func area(_ q: VNRectangleObservation) -> CGFloat {
      let p = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft]
      return abs((0..<4).reduce(0) { $0 + p[$1].x * p[($1 + 1) % 4].y - p[($1 + 1) % 4].x * p[$1].y }) / 2
    }
    let handler = VNImageRequestHandler(cgImage: cg, orientation: .up)
    let doc = VNDetectDocumentSegmentationRequest()
    let rect = VNDetectRectanglesRequest()
    rect.minimumAspectRatio = 0.08
    rect.maximumAspectRatio = 1
    rect.minimumSize = 0.25
    rect.quadratureTolerance = 25
    rect.minimumConfidence = 0.6
    rect.maximumObservations = 4
    try? handler.perform([doc, rect])
    let candidates = (doc.results?.filter { $0.confidence > 0.5 } ?? []) + (rect.results?.sorted { area($0) > area($1) } ?? [])
    guard let q = candidates.first(where: { area($0) >= 0.1 }), area(q) < 0.97 else { return nil }
    let ci = CIImage(cgImage: cg)
    let w = ci.extent.width, h = ci.extent.height
    let filter = CIFilter.perspectiveCorrection()
    filter.inputImage = ci
    filter.topLeft = CGPoint(x: q.topLeft.x * w, y: q.topLeft.y * h)
    filter.topRight = CGPoint(x: q.topRight.x * w, y: q.topRight.y * h)
    filter.bottomLeft = CGPoint(x: q.bottomLeft.x * w, y: q.bottomLeft.y * h)
    filter.bottomRight = CGPoint(x: q.bottomRight.x * w, y: q.bottomRight.y * h)
    guard let out = filter.outputImage, out.extent.width > 200, out.extent.height > 200 else { return nil }
    return CIContext().createCGImage(out, from: out.extent)
  }

  struct Segment { var text: String; var level: CGFloat; var minX: CGFloat; var maxX: CGFloat; var height: CGFloat }

  static func columns(_ boxes: [Box], level: (Box) -> CGFloat) -> [String] {
    var segs: [Segment] = []
    for b in boxes.sorted(by: { $0.minX < $1.minX }) {
      let l = level(b), maxX = max(b.topRight.x, b.bottomRight.x)
      if let k = segs.indices.last(where: { abs(segs[$0].level - l) < max(segs[$0].height, b.height) * 0.5 && b.minX - segs[$0].maxX < max(segs[$0].height, b.height) * 3 && b.minX - segs[$0].maxX > -b.height }) {
        segs[k].text += " " + b.text; segs[k].maxX = max(segs[k].maxX, maxX)
      } else { segs.append(Segment(text: b.text, level: l, minX: b.minX, maxX: maxX, height: b.height)) }
    }
    segs.sort { $0.level > $1.level }
    let letters = { (s: String) in s.unicodeScalars.filter { CharacterSet.letters.contains($0) }.count }
    let left = segs.map(\.minX).min() ?? 0, right = segs.map(\.maxX).max() ?? 1
    let hasPrice = segs.map { !numbers($0.text).isEmpty }
    let starts = segs.map { $0.minX < left + (right - left) * 0.3 }
    let mixed = segs.indices.map { hasPrice[$0] && starts[$0] && letters(segs[$0].text) >= 3 }
    let names = segs.indices.filter { starts[$0] && letters(segs[$0].text) >= 3 }
    let prices = segs.indices.filter { hasPrice[$0] && (!starts[$0] || mixed[$0]) }
    let h = median(segs.map(\.height)) ?? 0.01
    let pairs = align(names, prices, offset: { (segs[$0].level - segs[$1].level) / h }, allowed: { a, b in mixed[a] || mixed[b] ? a == b : true })
    var used = Set<Int>()
    var out: [(level: CGFloat, text: String)] = []
    for (n, p) in pairs {
      used.insert(n); used.insert(p)
      out.append((segs[n].level, n == p ? segs[n].text : "\(segs[n].text)  \(segs[p].text)"))
    }
    for i in segs.indices where !used.contains(i) { out.append((segs[i].level, segs[i].text)) }
    return out.sorted { $0.level > $1.level }.map(\.text)
  }

  static func align(_ a: [Int], _ b: [Int], offset: (Int, Int) -> CGFloat, allowed: (Int, Int) -> Bool) -> [(Int, Int)] {
    let gap: CGFloat = 1, reach = 4
    guard !a.isEmpty, !b.isEmpty else { return [] }
    var best = Array(repeating: Array(repeating: CGFloat.infinity, count: b.count), count: a.count)
    var from = Array(repeating: Array(repeating: (-1, -1), count: b.count), count: a.count)
    for i in a.indices {
      for j in b.indices where allowed(a[i], b[j]) {
        let off = offset(a[i], b[j])
        guard abs(off) < 3 else { continue }
        var cost = gap * CGFloat(i + j) + abs(off) * 0.3
        var prev = (-1, -1)
        for pi in max(0, i - reach)..<i {
          for pj in max(0, j - reach)..<j where best[pi][pj] < .infinity {
            let c = best[pi][pj] + abs(off - offset(a[pi], b[pj])) * 2 + gap * CGFloat(i - pi - 1 + j - pj - 1) + abs(off) * 0.3
            if c < cost { cost = c; prev = (pi, pj) }
          }
        }
        best[i][j] = cost; from[i][j] = prev
      }
    }
    var end = (-1, -1), total = gap * CGFloat(a.count + b.count)
    for i in a.indices { for j in b.indices where best[i][j] < .infinity {
      let c = best[i][j] + gap * CGFloat(a.count - 1 - i + b.count - 1 - j)
      if c < total { total = c; end = (i, j) }
    } }
    var pairs: [(Int, Int)] = []
    while end.0 >= 0 { pairs.append((a[end.0], b[end.1])); end = from[end.0][end.1] }
    return pairs.reversed()
  }

  static let price = try! NSRegularExpression(pattern: #"(?<!\d[.,])(-?\d{1,6}[.,]\d{2})(?!\d|[.,]\d)"#)
  static let totalWords = ["suma pln", "do zapłaty", "do zaplaty", "total", "suma", "razem", "сума", "до сплати", "разом", "всього", "до оплати", "summe", "gesamt", "amount due", "to pay", "итого", "всего", "totale", "importe"]
  static let discountWords = ["opust", "rabat", "upust", "znizka", "obnizka", "promocja", "kupon", "storno", "anulow", "discount", "знижка", "скидка", "сторно"]
  static let negativePrice = try! NSRegularExpression(pattern: #"(?:^|\s)-\s?\d{1,6}[.,]\d{2}(?:[A-Ga-g]|\s\p{Lu})?\.?\s*$"#)
  static func isDiscount(_ raw: String) -> Bool {
    discountWords.contains(where: fold(raw).contains) || negativePrice.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)) != nil
  }
  static func discounted(_ items: inout [Item], by amount: Double) {
    guard let last = items.last, amount > 0 else { return }
    if abs(last.price - amount) < 0.005 { items.removeLast(); return }
    guard last.price - amount > 0.004 else { return }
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

  static func isFiscal(_ lines: [String]) -> Bool {
    let low = lines.map(key)
    return low.contains(where: isHeader) || isUkrainian(low)
  }
  static let gluedDiscount = try! NSRegularExpression(pattern: #"^(.*\d[.,]\d{2}[A-Ga-g]?)\s+(-\s?\d{1,6}[.,]\d{2}[A-Ga-g]?\.?)\s*$"#)
  static func unglue(_ raw: [String]) -> [String] {
    raw.map { $0.replacingOccurrences(of: #"(\d[.,]) (\d{2})(?!\d)"#, with: "$1$2", options: .regularExpression) }.flatMap { l -> [String] in
      guard let m = gluedDiscount.firstMatch(in: l, range: NSRange(l.startIndex..., in: l)),
            let a = Range(m.range(at: 1), in: l), let b = Range(m.range(at: 2), in: l),
            let price = trailingPrice(String(l[a])), price > 0 else { return [l] }
      return [String(l[a]), String(l[b])]
    }
  }
  static let unitColumn = #"(?i)\s+(?:пор\p{L}*|шт|кг|л|г|szt|kg|pcs|porc\p{L}*)\.?\s+\d{1,3}(?:[.,]\d{1,3})?\s*$|\s{2,}\d{1,3}\s*$"#
  static func itemName(_ raw: String) -> String {
    itemNameWithColumns(raw).replacingOccurrences(of: unitColumn, with: "", options: .regularExpression)
  }
  static func itemNameWithColumns(_ raw: String) -> String {
    if let m = quantity.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)), let r = Range(m.range, in: raw) { return String(raw[..<r.lowerBound]).trimmingCharacters(in: .whitespaces) }
    return raw.replacingOccurrences(of: #"\s*-?\d{1,6}[.,]\d{2}.*$"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
  }
  static func isHeader(_ low: String) -> Bool { low.contains("paragon fiskalny") || low.contains("niefiskalny") }

  static let misreads: [(String, String)] = [
    (#"\bs[uv][mn]a\b"#, "suma"), (#"\bsuma p[l1i|][nm]\b"#, "suma pln"), (#"\bparag[o0]n\b"#, "paragon"),
    (#"\bf[i1l]skaln[yv]\b"#, "fiskalny"), (#"\bzap[l1i]aty\b"#, "zaplaty"),
  ]
  static func key(_ s: String) -> String {
    misreads.reduce(fold(s).replacingOccurrences(of: #"[:\s]+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)) {
      $0.replacingOccurrences(of: $1.0, with: $1.1, options: .regularExpression)
    }
  }

  static let quantity = try! NSRegularExpression(pattern: #"(^|\s)[\dIl]+(?:[.,]\d+)?\s*(?:sz\p{L}?|kg|кг|шт|x|×|х|\*|\+|=(?=\s*\d))|(^|\s)\d+[.,]\d+\s?[^\s\d.,]\s?(?=\d)|\s+x\s*\d"#, options: [.caseInsensitive])

  static func scan(_ lines: [String], _ low: [String], _ range: Range<Int>) -> [Item] {
    var items: [Item] = []
    var pendingName: String? = nil
    var awaitingDiscount = false
    for i in range {
      let raw = lines[i].trimmingCharacters(in: .whitespaces)
      let nums = numbers(raw)
      if skipped.contains(where: low[i].contains) { pendingName = nil; continue }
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
      name = name.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: #"[\s-][A-G]$"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
      if name.rangeOfCharacter(from: .letters) == nil || name.count < 2 { name = pendingName ?? name }
      else if let p = pendingName, name.count < 4 { name = "\(p) \(name)" }
      pendingName = nil
      guard let price = lineTotal(raw) ?? trailingPrice(raw) ?? nums.last, price > 0, name.rangeOfCharacter(from: .letters) != nil else { continue }
      items.append(Item(name: prettyName(name), price: price))
    }
    return items
  }
  static let skipped = ["акциз", "укт зед", "уктзед", "штрихкод"]

  static func fiscal(lines raw: [String]) -> Parse? {
    let lines = unglue(raw)
    let low = lines.map(key)
    guard let head = low.firstIndex(where: isHeader) else { return isUkrainian(low) ? ukrainian(lines, low) : nil }
    let endMarkers = ["sprzedaz", "sprzed.", "opod.", "sp.op", "sp. op", "ptu ", "kwota ptu", "suma", "razem", "opakowania", "kaucja", "do zaplaty", "rozliczenie"]
    var end = lines.count
    for i in (head + 1)..<lines.count where endMarkers.contains(where: { low[i].hasPrefix($0) || low[i].contains(" \($0)") }) { end = i; break }
    var items = scan(lines, low, (head + 1)..<max(head + 1, end))
    func value(near label: String) -> Double? {
      guard let i = low.firstIndex(where: { $0.contains(label) && !$0.contains("suma ptu") }) else { return nil }
      let own = numbers(lines[i].replacingOccurrences(of: #"(?i)ptu\s*[a-z]\s*\d+%"#, with: "", options: .regularExpression))
      if let v = own.last, v > 0 { return v }
      for j in [i + 1, i - 1] where j >= 0 && j < lines.count { if let v = numbers(lines[j]).last, v > 0, !low[j].contains("ptu") || low[j].contains("suma ptu") { return v } }
      return nil
    }
    var total = value(near: "suma pln")
    let paid = value(near: "do zaplaty") ?? value(near: "aplaty") ?? lines.lazy.compactMap { l -> Double? in fold(l).contains("pln") && !fold(l).contains("suma") ? numbers(l).last : nil }.first
    let sum = (items.reduce(0) { $0 + $1.price } * 100).rounded() / 100
    if let t = total, abs(t - sum) > 0.004, sum > 0 {
      let deposits = low.indices.filter { low[$0].contains("kaucja") }.flatMap { numbers(lines[$0]) }
      let printed = [paid, value(near: "razem"), value(near: "karta"), value(near: "placono")].compactMap { $0 }
      if printed.contains(where: { p in abs(p - sum) < 0.005 || deposits.contains { abs(p - $0 - sum) < 0.005 } }) { total = sum }
    }
    let deposit = low.firstIndex { $0.range(of: #"\b[kc(]?a[uv][cl1]j"#, options: .regularExpression) != nil }
    let returnable = deposit != nil || low.contains(where: { $0.contains("opakowania zwrot") })
    if let t = total, returnable {
      let payWords = ["platnos", "zaplaty", "karta", "gotowka", "blik"]
      let offered = low.indices.filter { i in payWords.contains { low[i].contains($0) } }
        .flatMap { i in numbers(lines[i]) + (i + 1 < lines.count ? numbers(lines[i + 1]) : []) }
      let deposits = offered.filter { c in
        let extra = (c - t) / 0.5
        return c > t + 0.004 && c - t <= 50 && abs(extra - extra.rounded()) < 0.01
      }
      if let c = deposits.max() { total = c }
    }
    if let t = total, returnable, !items.isEmpty {
      let gap = ((t - items.reduce(0) { $0 + $1.price }) * 100).rounded() / 100
      if gap > 0, gap <= 50, abs(gap / 0.5 - (gap / 0.5).rounded()) < 0.01 {
        let name = deposit.map { prettyName(itemName(lines[$0]).replacingOccurrences(of: #"^\W+"#, with: "", options: .regularExpression)) } ?? ""
        items.append(Item(name: name.rangeOfCharacter(from: .letters) == nil ? "Kaucja" : name, price: gap))
      }
    }
    if total == nil { total = paid }
    if total == nil, !items.isEmpty { total = items.reduce(0) { $0 + $1.price } }
    guard let t = total, t > 0 else { return nil }
    return Parse(merchant: merchantName(in: Array(lines.prefix(head))), total: t, currency: "PLN", date: date(in: lines), items: items,
                 paid: paid.flatMap { $0 - t > 0.004 ? $0 : nil }, category_id: nil, category_name: nil, summary: "", method: "fiscal", text: "")
  }

  static func isUkrainian(_ low: [String]) -> Bool {
    low.contains { $0.contains("фіскальн") || $0.contains("фiскальн") || $0.contains("прро") || $0.hasPrefix("фн ") || $0.hasPrefix("касовии чек") }
  }
  static let uaEnds = ["сума", "до сплати", "разом", "всього", "итого", "пдв", "підсумок", "пiдсумок"]
  static let uaHeader = ["тов ", "фоп", "пп ", "прат", "магазин", "супермаркет", "гіпермаркет", "м.", "вул", "просп", "пн ", "ід ", "ідент", "код ", "касир", "каса", "чек №", "чек n", "зн ", "фн ", "тел", "адрес"]

  static func ukrainian(_ lines: [String], _ low: [String]) -> Parse? {
    let end = low.firstIndex { l in uaEnds.contains { l.hasPrefix($0) } } ?? lines.count
    let headerish = { (i: Int) in uaHeader.contains { low[i].hasPrefix($0) || low[i].contains(" \($0)") } }
    let firstPriced = (0..<end).first { !numbers(lines[$0]).isEmpty && !headerish($0) } ?? end
    let start = (0..<firstPriced).last(where: headerish).map { $0 + 1 } ?? 0
    let items = scan(lines, low, start..<max(start, end))
    let totalAt = low.firstIndex { l in
      (l.hasPrefix("сума") && !l.contains("знижк") && !l.contains("пдв") && !l.contains("без")) || ["до сплати", "разом", "всього", "итого"].contains { l.hasPrefix($0) }
    }
    var total = totalAt.flatMap { i in numbers(lines[i]).last ?? (i + 1 < lines.count ? numbers(lines[i + 1]).last : nil) }
    if total == nil, !items.isEmpty { total = items.reduce(0) { $0 + $1.price } }
    guard let t = total, t > 0 else { return nil }
    return Parse(merchant: merchantName(in: Array(lines.prefix(start))), total: t, currency: "UAH", date: date(in: lines), items: items,
                 paid: nil, category_id: nil, category_name: nil, summary: "", method: "fiscal", text: "")
  }

  static func merchantName(in header: [String]) -> String {
    let segments = header.flatMap { $0.components(separatedBy: "  ") }.map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.rangeOfCharacter(from: .letters) != nil }
    if let quoted = segments.lazy.compactMap({ seg -> String? in
      guard let m = seg.range(of: #"["„“«]([^"”“»]+)["”“»]"#, options: .regularExpression) else { return nil }
      return String(seg[m]).trimmingCharacters(in: CharacterSet(charactersIn: "\"„”“«»"))
    }).first { return cleanMerchant(quoted, keepCase: true) }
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
    let t = fixCase(s.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: #"^\d{5,}\s+(?=\p{L})"#, with: "", options: .regularExpression)
      .replacingOccurrences(of: #"^(?:[A-G]_+|[_.,*]+)(?=\p{L})"#, with: "", options: .regularExpression))
      .replacingOccurrences(of: #"(?<=\s)\|(?=\s)"#, with: "I", options: .regularExpression)
    let upper = t.unicodeScalars.filter { CharacterSet.uppercaseLetters.contains($0) }.count
    let lower = t.unicodeScalars.filter { CharacterSet.lowercaseLetters.contains($0) }.count
    guard upper >= 3, upper >= lower * 3 else { return t.first.map { String($0).uppercased() + t.dropFirst() } ?? t }
    return t.lowercased().split(separator: " ").map { w in w.first.map { String($0).uppercased() + w.dropFirst() } ?? "" }.joined(separator: " ")
  }

  static func cleanMerchant(_ s: String, keepCase: Bool = false) -> String {
    var t = s.replacingOccurrences(of: #"["„”«»*#]"#, with: " ", options: .regularExpression)
    t = t.replacingOccurrences(of: #"(?i)^\s*(sklep|shop|store|market|тов|фоп|пп|прат|пат)\s+"#, with: "", options: .regularExpression)
    t = t.replacingOccurrences(of: #"(?i)\s+(sp\.?\s*z\.?\s*o\.?\s*o\.?|sp\.?\s*[jkp]\.?|s\.\s?a\.?|spółka)(\s.*)?$"#, with: "", options: .regularExpression)
    t = t.split(separator: " ").filter { $0.rangeOfCharacter(from: .decimalDigits) == nil }.joined(separator: " ")
    t = fixCase(t.trimmingCharacters(in: .whitespacesAndNewlines))
    if !keepCase, t.count > 3, t == t.uppercased() { t = t.capitalized }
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
    let ukrainian = lines.joined().range(of: #"[іїєґІЇЄҐ]"#, options: .regularExpression) != nil
    let currency: String? = all.contains("zł") || all.contains("zl ") || all.contains(" pln") ? "PLN" : all.contains("€") || all.contains(" eur") ? "EUR" : all.contains("₴") || all.contains("грн") || all.contains(" uah") ? "UAH" : all.contains("$") || all.contains(" usd") ? "USD" : all.contains("£") || all.contains(" gbp") ? "GBP" : ukrainian ? "UAH" : nil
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

  static let quantityTimesPrice = try! NSRegularExpression(pattern: #"(?<![\d.,\p{L}])(\d{1,4}(?:[.,]\d{1,3})?)(?:\s*(?:kg|кг|sz\p{L}?|шт|pcs)\.?\s*(?:[*x×х+#]\s*)?|\s*[*x×х+#]\s*)(\d{1,6}[.,]\d{2})(?!\d)"#, options: [.caseInsensitive])
  static let trailing = try! NSRegularExpression(pattern: #"(?<![\d.,])(\d{1,6}[.,]\d{2})(?:[0-9\p{L}]|\s\p{L})?\.?\s*$"#)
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

  static func sourceLine(_ item: Item, in lines: [String]) -> String? {
    let name = fold(item.name).trimmingCharacters(in: .whitespaces)
    guard name.count >= 3 else { return nil }
    return lines.first { fold(fixCase($0)).contains(name) && numbers($0).contains { abs($0 - item.price) < 0.005 } }
      ?? lines.first { fold(fixCase($0)).contains(name) }
  }

  static func choices(_ line: String) -> [Double] {
    var out: [Double] = []
    for v in [lineTotal(line), trailingPrice(line)].compactMap({ $0 }) + numbers(line) where v > 0 && !out.contains(where: { abs($0 - v) < 0.005 }) { out.append(v) }
    return out
  }

  static func fitTotal(_ items: [Item], lines: [String], total: Double) -> [Item] {
    let sum = items.reduce(0) { $0 + $1.price }
    let gap = total - sum
    guard total > 0, abs(gap) > 0.015, items.count <= 120 else { return items }
    let options: [[Double]] = items.map { item in
      guard let line = sourceLine(item, in: lines) else { return [] }
      let c = choices(line)
      return c.contains(where: { abs($0 - item.price) < 0.005 }) ? c.filter { abs($0 - item.price) >= 0.005 } : []
    }
    let open = options.indices.filter { !options[$0].isEmpty }
    func with(_ changes: [(Int, Double)]) -> [Item] {
      var out = items
      for (i, v) in changes { out[i] = Item(name: items[i].name, price: v) }
      return out
    }
    for i in open { for v in options[i] where abs(v - items[i].price - gap) < 0.015 { return with([(i, v)]) } }
    for (n, i) in open.enumerated() { for j in open.dropFirst(n + 1) {
      for v in options[i] { for w in options[j] where abs(v - items[i].price + w - items[j].price - gap) < 0.015 { return with([(i, v), (j, w)]) } }
    } }
    return items
  }

  static func reconcile(_ items: [Item], lines: [String]) -> [Item] {
    items.map { item in
      let name = fold(item.name).trimmingCharacters(in: .whitespaces)
      let first = name.split(separator: " ").first.map(String.init) ?? ""
      let line = lines.first(where: { name.count >= 3 && fold(fixCase($0)).hasPrefix(name) })
        ?? lines.first(where: { first.count >= 3 && fold(fixCase($0)).hasPrefix(first) && numbers($0).contains(where: { abs($0 - item.price) < 0.005 }) })
      let product = line.flatMap(lineTotal).flatMap { p in numbers(line!).contains(where: { abs($0 - p) < 0.005 }) ? p : nil }
      guard let line, let total = product ?? trailingPrice(line), abs(total - item.price) > 0.004 else { return item }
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
    let short = try! NSRegularExpression(pattern: #"(?<![\d.,])(\d{2})[./-](\d{2})[./-](\d{2})(?![\d.,%])"#)
    for l in lines {
      guard let m = short.firstMatch(in: l, range: NSRange(l.startIndex..., in: l)) else { continue }
      let part = { (k: Int) in Range(m.range(at: k), in: l).flatMap { Int(l[$0]) } ?? 0 }
      let (d, mo, y) = (part(1), part(2), part(3))
      if (1...31).contains(d), (1...12).contains(mo), (20...40).contains(y) { return String(format: "20%02d-%02d-%02d", y, mo, d) }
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
