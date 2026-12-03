import React
import UIKit

@MainActor
enum KPQuickLog {
  static let quickActionType = "dev.kopiyka.log"
  static let scanActionType = "dev.kopiyka.scan"
  static func link(for item: UIApplicationShortcutItem?) -> URL? {
    switch item?.type {
    case quickActionType: return KP.url("log")
    case scanActionType: return KP.url("log?scan=1")
    default: return nil
    }
  }

  private static var consumedColdShortcut = false

  static func launchOptions(for options: [UIApplication.LaunchOptionsKey: Any]?) -> [UIApplication.LaunchOptionsKey: Any]? {
    consumedColdShortcut = false
    guard let link = link(for: options?[.shortcutItem] as? UIApplicationShortcutItem),
          options?[.url] == nil else { return options }
    consumedColdShortcut = true
    var out = options ?? [:]
    out[.url] = link
    return out
  }

  static func handleOpen(url: URL) -> Bool { false }

  static func deliver(_ url: URL) {
    guard UIApplication.shared.applicationState == .active else {
      var token: NSObjectProtocol?
      token = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
        if let token { NotificationCenter.default.removeObserver(token) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { post(url) }
      }
      return
    }
    post(url)
  }

  private static func post(_ url: URL) { RCTLinkingManager.application(UIApplication.shared, open: url, options: [:]) }

  static func handleShortcut(_ item: UIApplicationShortcutItem) -> URL? {
    guard let url = link(for: item) else { return nil }
    if consumedColdShortcut { consumedColdShortcut = false; return nil }
    return url
  }
}
