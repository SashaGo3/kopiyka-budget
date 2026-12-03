import Foundation
import WatchConnectivity
import WidgetKit
import CoreLocation

final class WatchBridge: NSObject, WCSessionDelegate {
  static let shared = WatchBridge()
  private var activated = false

  func activate() {
    guard WCSession.isSupported(), !activated else { return }
    activated = true
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  var isPaired: Bool { WCSession.isSupported() && WCSession.default.isPaired }

  @discardableResult
  func pushState() -> String {
    let json = KPStore.buildState().forWatch().json()
    if WCSession.isSupported(), WCSession.default.activationState == .activated, WCSession.default.isPaired, WCSession.default.isWatchAppInstalled {
      let at = Date().timeIntervalSince1970
      if json.utf8.count <= Self.inlineLimit {
        try? WCSession.default.updateApplicationContext(["state": json, "at": at])
      } else {
        sendStateFile(json, at: at)
      }
    }
    return json
  }

  static let inlineLimit = 60_000

  func stateReply(_ json: String) -> [String: Any] { json.utf8.count <= Self.inlineLimit ? ["state": json] : [:] }

  private func sendStateFile(_ json: String, at: TimeInterval) {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("watch-state-\(Int(at * 1000)).json")
    guard (try? Data(json.utf8).write(to: url, options: .atomic)) != nil else { return }
    for t in WCSession.default.outstandingFileTransfers where t.file.metadata?["kind"] as? String == "state" { t.cancel() }
    WCSession.default.transferFile(url, metadata: ["kind": "state", "at": at])
  }

  static func didWrite() {
    WidgetCenter.shared.reloadAllTimelines()
    NotificationCenter.default.post(name: KP.externalChange, object: nil)
  }

  private func geocode(id: String, lat: Double, lon: Double) {
    CLGeocoder().reverseGeocodeLocation(CLLocation(latitude: lat, longitude: lon)) { [weak self] marks, _ in
      guard let p = marks?.first, let place = p.kpPlaceName else { return }
      Task { if await KPWrites.updatePlace(id: id, place: place).ok { Self.didWrite(); self?.pushState() } }
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    guard activationState == .activated, !KPWrites.isClaimed else { return }
    pushInBackground()
  }
  func session(_ session: WCSession, didFinish fileTransfer: WCSessionFileTransfer, error: Error?) {
    try? FileManager.default.removeItem(at: fileTransfer.file.fileURL)
  }
  func sessionDidBecomeInactive(_ session: WCSession) {}
  func sessionDidDeactivate(_ session: WCSession) { session.activate() }
  func sessionWatchStateDidChange(_ session: WCSession) { if session.isWatchAppInstalled { pushInBackground() } }

  private func pushInBackground() {
    DispatchQueue.global(qos: .utility).async { [weak self] in _ = self?.pushState() }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    Task { replyHandler(await handle(message)) }
  }
  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { Task { _ = await handle(message) } }
  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { Task { _ = await handle(userInfo) } }

  private func handle(_ m: [String: Any]) async -> [String: Any] {
    guard let type = m["type"] as? String else { return ["ok": false] }
    switch type {
    case "addTransaction":
      guard let account = m["account_id"] as? String, let minor = m["amount_minor"] as? Int else { return ["ok": false] }
      let id = (m["id"] as? String)?.isEmpty == false ? m["id"] as! String : UUID().uuidString.lowercased()
      let r = await KPWrites.addTransaction(id: id, accountId: account, amountMinor: minor, categoryId: m["category_id"] as? String,
                                            tagIds: m["tag_ids"] as? [String] ?? [], note: m["note"] as? String,
                                            lat: m["lat"] as? Double, lon: m["lon"] as? Double, place: m["place"] as? String, source: "watch")
      if r.ok {
        Self.didWrite()
        if let lat = m["lat"] as? Double, let lon = m["lon"] as? Double, (m["place"] as? String)?.isEmpty != false { geocode(id: id, lat: lat, lon: lon) }
      }
      var reply: [String: Any] = ["ok": r.ok]
      reply.merge(stateReply(pushState())) { a, _ in a }
      if !r.ok, let e = r.error { reply["error"] = e }
      return reply
    case "delete":
      guard let id = m["id"] as? String else { return ["ok": false] }
      let r = await KPWrites.deleteTransaction(id: id)
      if r.ok { Self.didWrite() }
      return ["ok": r.ok].merging(stateReply(pushState())) { a, _ in a }
    case "approve":
      guard let id = m["id"] as? String else { return ["ok": false] }
      let r = await KPWrites.approve(id: id, categoryId: m["category_id"] as? String, tagIds: m["tag_ids"] as? [String] ?? [])
      if r.ok { Self.didWrite() }
      return ["ok": r.ok].merging(stateReply(pushState())) { a, _ in a }
    case "suggest":
      guard let lat = m["lat"] as? Double, let lon = m["lon"] as? Double else { return ["ok": false] }
      var r: [String: Any] = ["ok": true]
      if let c = await KPStore.suggestCategoryNear(lat: lat, lon: lon) { r["category_id"] = c }
      return r
    case "state", "requestSnapshot", "lists":
      return ["ok": true].merging(stateReply(pushState())) { a, _ in a }
    default:
      return ["ok": false]
    }
  }
}
