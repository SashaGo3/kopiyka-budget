import Foundation
import UserNotifications

enum KPNotify {
  static let paymentThread = "kopiyka.shortcut"

  static func payment(id: String, link: String, title: String, body: String, line: String, attention: Bool, badge: Int?) async {
    let center = UNUserNotificationCenter.current()
    guard await center.notificationSettings().authorizationStatus == .authorized else { return }

    let delivered = await center.deliveredNotifications().filter { $0.request.content.threadIdentifier == paymentThread }
    var lines: [[String: Any]] = []
    for n in delivered.sorted(by: { $0.date < $1.date }) {
      let info = n.request.content.userInfo
      if let earlier = info["lines"] as? [[String: Any]] { lines.append(contentsOf: earlier) }
      else if let rid = info["transaction_id"] as? String {
        lines.append(["id": rid, "line": n.request.content.title, "attention": false, "link": (info["url"] as? String) ?? ""])
      }
    }
    lines.removeAll { ($0["id"] as? String) == id }
    lines.append(["id": id, "line": line, "attention": attention, "link": "\(KP.scheme)://\(link)"])
    if lines.count > 20 { lines = Array(lines.suffix(20)) }
    if !delivered.isEmpty { center.removeDeliveredNotifications(withIdentifiers: delivered.map(\.request.identifier)) }

    let content = UNMutableNotificationContent()
    content.threadIdentifier = paymentThread
    if lines.count == 1 {
      content.title = title
      content.body = body
      content.userInfo = ["url": "\(KP.scheme)://\(link)", "transaction_id": id, "lines": lines]
    } else {
      let waiting = lines.filter { ($0["attention"] as? Bool) == true }.count
      let shown = lines.suffix(4).reversed().map { "• \(($0["line"] as? String) ?? "")" }
      var body = shown.joined(separator: "\n")
      if lines.count > 4 { body += "\n" + L10n.Notify.batchMore(count: lines.count - 4) }
      if waiting > 0 { body += "\n" + L10n.Notify.batchAttention(count: waiting) }
      content.title = L10n.Notify.batchTitle(count: lines.count)
      content.body = body
      content.userInfo = ["url": "\(KP.scheme)://\(waiting > 0 ? "pending" : "transactions")", "transaction_id": id,
                          "transaction_ids": lines.compactMap { $0["id"] as? String }, "lines": lines]
    }
    if let badge { content.badge = NSNumber(value: badge) }
    content.sound = nil

    try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
  }

  static func badge(_ count: Int) async {
    let center = UNUserNotificationCenter.current()
    guard await center.notificationSettings().badgeSetting == .enabled else { return }
    try? await center.setBadgeCount(count)
  }

  static func pendingEvenings(count: Int, time: String?) async {
    guard count > 0, time != "off" else { return }
    let parts = (time ?? "22:00").split(separator: ":").compactMap { Int($0) }
    guard parts.count == 2 else { return }
    let center = UNUserNotificationCenter.current()
    guard await center.notificationSettings().authorizationStatus == .authorized else { return }
    let cal = Calendar.current
    let now = Date()
    var added = 0
    for day in 0..<4 where added < 3 {
      guard let base = cal.date(byAdding: .day, value: day, to: cal.startOfDay(for: now)),
            let fire = cal.date(bySettingHour: parts[0], minute: parts[1], second: 0, of: base), fire > now else { continue }
      let content = UNMutableNotificationContent()
      content.title = L10n.Notify.eveningTitle
      content.body = L10n.Notify.eveningBody(count: count)
      content.badge = NSNumber(value: count)
      content.userInfo = ["url": "\(KP.scheme)://pending", "kind": "pending_evening"]
      let f = DateFormatter()
      f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
      let comps = cal.dateComponents([.year, .month, .day, .hour, .minute], from: fire)
      let request = UNNotificationRequest(identifier: "kopiyka.pending.evening.\(f.string(from: fire))", content: content,
                                          trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false))
      try? await center.add(request)
      added += 1
    }
  }
}
