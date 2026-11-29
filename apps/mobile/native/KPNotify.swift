import Foundation
import UserNotifications

/**
 What the Shortcut automation says after it logs a payment (`LogPaymentIntent`).

 The automation runs with the app closed, so without a word from it a purchase only turns up in a
 list days later. One notification per payment, then — but never a pile of them: a bank that reports
 a busy Saturday leaves ten notices nobody reads, and Notification Center is not a transaction log.
 So every one of these carries the same `threadIdentifier`, and posting a new one takes the
 delivered ones in: one notification lists every payment not yet dealt with ("3 payments: Żabka
 −12,00 PLN, …"), says how many of them want a look, and replaces the ones before it. Each line rides
 along in `userInfo` (`lines`), so the next payment can rebuild the list. It goes once all its
 entries have been dealt with — approved, deleted or opened — which the app does, since only it sees
 that happen (`dismissSettledPaymentNotices`, `transaction_ids`).

 Deliberately not a fixed identifier for the request itself, which would also replace the banner:
 the app follows a tapped notification by identifier and remembers the last one it followed
 (`src/app/_layout.tsx`), so a reused id would make the second tap of a session do nothing.

 Nothing here asks for permission. An intent runs in the background off a notification, where a
 permission prompt has nobody in front of it; `add` simply fails when notifications are not allowed,
 and Settings → Automate with Shortcut is where that is said out loud.
 */
enum KPNotify {
  static let paymentThread = "kopiyka.shortcut"

  /// Post the one payment notification, replacing whatever the automation last put on screen.
  /// `id` is the row it is about, `link` the route a tap opens (`transaction/<id>`, or
  /// `transfer/<id>` once the row became one side of a transfer). `badge` is how many entries are
  /// waiting in the Pending queue; nil leaves the badge alone.
  /// `line` is the payment in a few words for the list ("Żabka · −12,00 PLN"), `attention` whether it
  /// waits for a look (pending, guessed, not recognised).
  static func payment(id: String, link: String, title: String, body: String, line: String, attention: Bool, badge: Int?) async {
    let center = UNUserNotificationCenter.current()
    guard await center.notificationSettings().authorizationStatus == .authorized else { return }

    let delivered = await center.deliveredNotifications().filter { $0.request.content.threadIdentifier == paymentThread }
    // The payments still on screen, oldest first, then this one. One already in the list (a
    // repeat of the same row) is not listed twice.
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
    // Kept to the newest few: a notification is a glance, and the Pending queue has the rest.
    if lines.count > 20 { lines = Array(lines.suffix(20)) }
    if !delivered.isEmpty { center.removeDeliveredNotifications(withIdentifiers: delivered.map(\.request.identifier)) }

    let content = UNMutableNotificationContent()
    content.threadIdentifier = paymentThread
    if lines.count == 1 {
      content.title = title
      content.body = body
      // Tapping goes to the entry itself, which is the only thing there is to do about it.
      content.userInfo = ["url": "\(KP.scheme)://\(link)", "transaction_id": id, "lines": lines]
    } else {
      let waiting = lines.filter { ($0["attention"] as? Bool) == true }.count
      let shown = lines.suffix(4).reversed().map { "• \(($0["line"] as? String) ?? "")" }
      var body = shown.joined(separator: "\n")
      if lines.count > 4 { body += "\n" + L10n.Notify.batchMore(count: lines.count - 4) }
      if waiting > 0 { body += "\n" + L10n.Notify.batchAttention(count: waiting) }
      content.title = L10n.Notify.batchTitle(count: lines.count)
      content.body = body
      // Several payments: the tap goes where they can be dealt with together — the Pending queue
      // when any of them waits there, else the list. Every row's id rides along, and the app takes
      // the notification away once all of them are dealt with.
      content.userInfo = ["url": "\(KP.scheme)://\(waiting > 0 ? "pending" : "transactions")", "transaction_id": id,
                          "transaction_ids": lines.compactMap { $0["id"] as? String }, "lines": lines]
    }
    if let badge { content.badge = NSNumber(value: badge) }
    content.sound = nil   // it is a receipt, not an alarm; the bank already made the noise

    try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
  }

  /// Set the app icon's badge without a notification — when the payment notice itself is turned
  /// off, the badge still has to count what waits in the Pending queue.
  static func badge(_ count: Int) async {
    let center = UNUserNotificationCenter.current()
    guard await center.notificationSettings().badgeSetting == .enabled else { return }
    try? await center.setBadgeCount(count)
  }

  /// The evening reminder that `count` entries wait in the Pending queue, for the next few evenings
  /// at `time` ("HH:MM", meta `pending_reminder`; nil is the default 22:00, "off" schedules none).
  /// The same identifiers and `kind` the app uses (`schedulePendingEvenings`, src/lib/notifications.ts),
  /// so whichever of the two wrote last is the schedule; the app rebuilds it on its next write, and
  /// takes it away once the queue is empty. Only ever adds: with the app closed nothing here can
  /// empty the queue.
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
