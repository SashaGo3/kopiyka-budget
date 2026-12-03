import Foundation

enum KPL {
  static let defaultsKey = "kp.language"
  static let source = "en"

  private static let defaults = UserDefaults(suiteName: KP.appGroup)

  @discardableResult
  static func store(_ code: String) -> Bool {
    guard let d = defaults, !code.isEmpty, d.string(forKey: defaultsKey) != code else { return false }
    d.set(code, forKey: defaultsKey)
    return true
  }

  static var chosen: String? { defaults?.string(forKey: defaultsKey) }

  static var language: String {
    if let c = defaults?.string(forKey: defaultsKey), lproj(c) != nil { return c }
    return Bundle.main.preferredLocalizations.first ?? source
  }

  static var locale: Locale { locale(for: language) }

  static var numberLocale: Locale { Locale(identifier: language) }

  static func locale(for code: String) -> Locale {
    let current = Locale.current
    let wanted = Locale(identifier: code).language.languageCode
    if wanted == nil || current.language.languageCode == wanted { return current }
    var c = Locale.Components(locale: current)
    var language = Locale.Language.Components(identifier: code)
    if language.region == nil { language.region = current.language.region ?? current.region }
    c.languageComponents = language
    c.hourCycle = current.hourCycle
    return Locale(components: c)
  }

  private static var lprojCache: [String: Bundle?] = [:]
  private static let lprojLock = NSLock()
  private static func lproj(_ code: String) -> Bundle? {
    lprojLock.lock(); defer { lprojLock.unlock() }
    if let b = lprojCache[code] { return b }
    let b = Bundle.main.path(forResource: code, ofType: "lproj").flatMap(Bundle.init(path:))
    lprojCache[code] = b
    return b
  }

  static func string(_ key: String, _ args: CVarArg...) -> String {
    let missing = "\u{0}"
    var format = (lproj(language) ?? Bundle.main).localizedString(forKey: key, value: missing, table: nil)
    if format == missing { format = (lproj(source) ?? Bundle.main).localizedString(forKey: key, value: key, table: nil) }
    return String(format: format, locale: numberLocale, arguments: args)
  }
}

enum KPPreset {
  private static func own(_ key: String) -> [String] {
    let missing = "\u{0}"
    return Bundle.main.localizations.filter { $0 != "Base" }.compactMap { code in
      guard let path = Bundle.main.path(forResource: code, ofType: "lproj"), let b = Bundle(path: path) else { return nil }
      let s = b.localizedString(forKey: key, value: missing, table: nil)
      return s == missing ? nil : s
    }
  }
  private static func norm(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

  private static let former: [String: [String]] = [
    "home.utilities": ["Комунальні"],
    "bills": ["Платежі"],
    "bills.taxes": ["Taxes & fees", "Податки й комісії"],
  ]

  static func name(_ stored: String, preset: String?) -> String {
    guard let p = preset, !p.isEmpty else { return stored }
    let key = "preset.\(p).name"
    let names = own(key) + (former[p] ?? [])
    guard names.contains(where: { norm($0) == norm(stored) }) else { return stored }
    let shown = KPL.string(key)
    return shown == key ? stored : shown
  }

  static func matchText(_ stored: String?, preset: String?) -> String? {
    guard let d = stored, let p = preset, !p.isEmpty else { return stored }
    let all = own("preset.\(p).description")
    guard all.contains(where: { norm($0) == norm(d) }) else { return stored }
    return all.joined(separator: ", ")
  }
}
