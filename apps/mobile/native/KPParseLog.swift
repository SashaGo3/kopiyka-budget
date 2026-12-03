import Foundation

enum KPParseLog {
  static let fileName = "parse-log.jsonl"
  static var url: URL? { KP.container?.appendingPathComponent(fileName) }
  static let maxEntries = 300

  enum Outcome: String, Codable {
    case unreadable
    case ignored
    case failed
  }

  struct Entry: Codable {
    let at: String
    let outcome: String
    let text: String
    let amount: Double?
    let currency: String?
    let merchant: String?
    let card: String?
    let account: String?
    let note: String?
  }

  private static let lock = NSLock()
  private static let stamp: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime]; return f
  }()

  static func record(_ outcome: Outcome, text: String?, parse: KPPaymentText.Parse? = nil,
                     account: String? = nil, note: String? = nil) {
    guard let url else { return }
    let entry = Entry(at: stamp.string(from: Date()), outcome: outcome.rawValue,
                      text: String((text ?? parse?.text ?? "").prefix(600)),
                      amount: parse?.amount, currency: parse?.currency, merchant: parse?.merchant,
                      card: parse?.card, account: account, note: note)
    guard let line = try? JSONEncoder().encode(entry), let json = String(data: line, encoding: .utf8) else { return }
    lock.lock(); defer { lock.unlock() }
    var lines = (try? String(contentsOf: url, encoding: .utf8))?.split(separator: "\n").map(String.init) ?? []
    lines.append(json)
    if lines.count > maxEntries { lines.removeFirst(lines.count - maxEntries) }
    try? (lines.joined(separator: "\n") + "\n").write(to: url, atomically: true, encoding: .utf8)
  }
}
