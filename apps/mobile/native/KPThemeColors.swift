import UIKit
import ObjectiveC

struct KPThemeTrait: UITraitDefinition {
  static let defaultValue = 0
  static let affectsColorAppearance = true
  static let name = "KopiykaTheme"
  static let identifier = "dev.kopiyka.theme"
}

enum KPThemeColors {
  private static let lock = NSLock()
  nonisolated(unsafe) private static var table: [String: [String: (light: UIColor, dark: UIColor)]] = [:]
  nonisolated(unsafe) private static var theme = ""
  nonisolated(unsafe) private static var colors: [String: UIColor] = [:]
  nonisolated(unsafe) private static var generation = 0
  nonisolated(unsafe) private static var installed = false
  nonisolated(unsafe) private static var forced: UIUserInterfaceStyle = .unspecified
  static let prefix = "kp."
  private static let fallbackTheme = "graphite"

  static func define(_ json: [String: [String: [String]]]) -> Bool {
    install()
    var ok = true
    var parsed: [String: [String: (light: UIColor, dark: UIColor)]] = [:]
    for (name, byTheme) in json {
      for (id, pair) in byTheme {
        guard pair.count == 2, let l = parse(pair[0]), let d = parse(pair[1]) else { ok = false; continue }
        parsed[name, default: [:]][id] = (l, d)
      }
    }
    lock.lock()
    for (name, byTheme) in parsed { table[name, default: [:]].merge(byTheme) { _, new in new } }
    lock.unlock()
    if let probe = parsed.keys.first, UIColor(named: probe) == nil { return false }
    return ok
  }

  @discardableResult
  static func apply(_ id: String) -> Bool {
    lock.lock(); defer { lock.unlock() }
    let changed = theme != id
    theme = id
    return changed
  }

  @MainActor static func signal() {
    generation += 1
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      scene.traitOverrides[KPThemeTrait.self] = generation
      for window in scene.windows { refresh(window) }
    }
  }

  static func named(_ name: String) -> UIColor? {
    guard name.hasPrefix(prefix) else { return nil }
    lock.lock(); defer { lock.unlock() }
    if let c = colors[name] { return c }
    guard table[name] != nil else { return nil }
    let c = UIColor { traits in resolve(name, traits) }
    colors[name] = c
    return c
  }

  static func force(_ appearance: String) {
    lock.lock(); defer { lock.unlock() }
    forced = appearance == "dark" ? .dark : appearance == "light" ? .light : .unspecified
  }

  private static func resolve(_ name: String, _ given: UITraitCollection) -> UIColor {
    lock.lock()
    let entry = table[name]
    let pair = entry?[theme] ?? entry?[fallbackTheme] ?? entry?.values.first
    let style = forced
    lock.unlock()
    guard let pair else { return .clear }
    let traits = style == .unspecified || given.userInterfaceStyle == style
      ? given : UITraitCollection(traitsFrom: [given, UITraitCollection(userInterfaceStyle: style)])
    let c = traits.userInterfaceStyle == .dark ? pair.dark : pair.light
    return c.resolvedColor(with: traits)
  }

  @MainActor private static func refresh(_ window: UIWindow) {
    var seen = Set<ObjectIdentifier>()
    func walk(_ view: UIView) {
      guard seen.insert(ObjectIdentifier(view)).inserted else { return }
      if NSStringFromClass(type(of: view)).hasPrefix("RCT") {
        view.setNeedsDisplay()
        if view.responds(to: invalidateLayer) { view.traitCollection.performAsCurrent { _ = view.perform(invalidateLayer) } }
      }
      for sub in view.subviews { walk(sub) }
    }
    func visit(_ vc: UIViewController) {
      if let v = vc.viewIfLoaded { walk(v) }
      for child in vc.children { visit(child) }
      if let presented = vc.presentedViewController, presented.presentingViewController === vc { visit(presented) }
    }
    walk(window)
    if let root = window.rootViewController { visit(root) }
  }
  private static let invalidateLayer = NSSelectorFromString("invalidateLayer")

  private static func parse(_ value: String) -> UIColor? {
    if value.hasPrefix("@") { return system(String(value.dropFirst())) }
    return KPThemeTransition.color(hex: value)
  }

  private static func system(_ name: String) -> UIColor? {
    let sel = NSSelectorFromString(name.hasSuffix("Color") ? name : "\(name)Color")
    guard UIColor.responds(to: sel) else { return nil }
    return UIColor.perform(sel).takeUnretainedValue() as? UIColor
  }

  private static func install() {
    lock.lock(); defer { lock.unlock() }
    guard !installed else { return }
    installed = true
    let original = NSSelectorFromString("colorNamed:")
    let replacement = #selector(UIColor.kp_colorNamed(_:))
    guard let a = class_getClassMethod(UIColor.self, original), let b = class_getClassMethod(UIColor.self, replacement) else { return }
    method_exchangeImplementations(a, b)
  }
}

extension UIColor {
  @objc class func kp_colorNamed(_ name: String) -> UIColor? {
    if let c = KPThemeColors.named(name) { return c }
    return kp_colorNamed(name)
  }
}
