internal import ExpoModulesCore
import WidgetKit
import UIKit
import WatchConnectivity
import Darwin

private enum KPLaunch {
  nonisolated(unsafe) static var didFinishLaunching: Double?

  static func processStart() -> Double {
    var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    guard sysctl(&mib, u_int(mib.count), &info, &size, nil, 0) == 0 else { return Date().timeIntervalSince1970 * 1000 }
    let tv = info.kp_proc.p_starttime
    return Double(tv.tv_sec) * 1000 + Double(tv.tv_usec) / 1000
  }
}

final class KPBridgeModule: Module {
  private var observer: NSObjectProtocol?
  private var backgroundObserver: NSObjectProtocol?
  private let jsStart = Date().timeIntervalSince1970 * 1000

  func definition() -> ModuleDefinition {
    Name("KPBridge")
    Events("externalChange", "nativeWrite")

    OnCreate {
      KPRoundedFont.install()
      KPTextSize.install()
      KPLargeTitle.install()
      if KPLaunch.didFinishLaunching == nil { KPLaunch.didFinishLaunching = Date().timeIntervalSince1970 * 1000 }
      DispatchQueue.main.asyncAfter(deadline: .now() + 1) { WatchBridge.shared.activate() }
      self.observer = NotificationCenter.default.addObserver(forName: KP.externalChange, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("externalChange", [:])
      }
      self.backgroundObserver = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
        MainActor.assumeIsolated { KPBackgroundTime.begin() }
      }
    }
    OnDestroy {
      if let o = self.observer { NotificationCenter.default.removeObserver(o) }
      if let o = self.backgroundObserver { NotificationCenter.default.removeObserver(o) }
      DispatchQueue.main.async { KPBackgroundTime.end() }
      KPWrites.release()
    }

    Function("claimDatabase") { [weak self] in
      KPWrites.claim { m in self?.sendEvent("nativeWrite", m) }
    }
    Function("incomingReadings") { () -> [String: Double] in KPIncoming.current() }
    Function("finishNativeWrite") { (request: String, ok: Bool, error: String?, reply: [String: Any]) in
      KPWrites.finish(request: request, ok: ok, error: error, reply: reply)
    }

    Function("launchTimestamps") { [weak self] () -> [String: Double] in
      ["processStart": KPLaunch.processStart(), "didFinishLaunching": KPLaunch.didFinishLaunching ?? self?.jsStart ?? 0, "jsStart": self?.jsStart ?? 0]
    }

    Function("setLanguage") { (code: String) in
      guard KPL.store(code) else { return }
      WidgetCenter.shared.reloadAllTimelines()
    }

    Function("reloadWidgets") { WidgetCenter.shared.reloadAllTimelines() }
    Function("launchLink") { () -> String? in UserDefaults.standard.string(forKey: "KPLink") }
    AsyncFunction("updateWatch") { () -> String in WatchBridge.shared.pushState() }
    Function("isWatchPaired") { () -> Bool in WatchBridge.shared.isPaired }
    AsyncFunction("scanReceipt") { (uri: String) async throws -> [String: Any] in
      guard let url = URL(string: uri), let image = UIImage(contentsOfFile: url.path) else { throw KPReceipt.Failure.noImage }
      return KPReceipt.dictionary(try await KPReceipt.analyze(image: image))
    }
    AsyncFunction("readPhotoText") { (uri: String) async throws -> [String] in
      guard let url = URL(string: uri), let image = UIImage(contentsOfFile: url.path) else { throw KPReceipt.Failure.noImage }
      return try await KPReceipt.readText(image: image)
    }
    Function("canScanDocument") { () -> Bool in KPDocScan.isSupported }
    AsyncFunction("scanDocument") { (promise: Promise) in
      DispatchQueue.main.async {
        guard KPDocScan.isSupported, let top = KPDocScan.topViewController(in: KPThemeTransition.keyWindow()) else {
          promise.reject("ERR_SCAN_UNSUPPORTED", "The document camera is not available on this device"); return
        }
        KPDocScan.present(from: top) { r in
          switch r {
          case .success(let uri): promise.resolve(uri)
          case .failure(let e): promise.reject("ERR_SCAN", e.localizedDescription)
          }
        }
      }
    }
    AsyncFunction("understandReceipt") { (lines: [String]) async -> [String: Any] in
      KPReceipt.dictionary(await KPReceipt.analyze(lines: lines))
    }
    AsyncFunction("sortReceiptItems") { (names: [String], prices: [Double], merchant: String) async -> [String] in
      let items = zip(names, prices).map { KPReceipt.Item(name: $0, price: $1) }
      return await KPReceipt.categorize(items: items, merchant: merchant).map { $0 ?? "" }
    }

    AsyncFunction("setAppIcon") { (id: String?, promise: Promise) in
      let name = id.flatMap { $0.isEmpty ? nil : "AppIcon-\($0)" }
      DispatchQueue.main.async {
        let app = UIApplication.shared
        guard app.supportsAlternateIcons else {
          promise.reject("ERR_APP_ICON_UNSUPPORTED", "This device does not support alternate app icons")
          return
        }
        guard app.alternateIconName != name else { promise.resolve(); return }
        app.setAlternateIconName(name) { error in
          if let error { promise.reject("ERR_APP_ICON", error.localizedDescription) } else { promise.resolve() }
        }
      }
    }

    AsyncFunction("getAppIcon") { (promise: Promise) in
      DispatchQueue.main.async {
        let name = UIApplication.shared.alternateIconName
        promise.resolve(name.map { $0.hasPrefix("AppIcon-") ? String($0.dropFirst("AppIcon-".count)) : $0 })
      }
    }

    AsyncFunction("beginThemeTransition") { (x: Double?, y: Double?, promise: Promise) in
      DispatchQueue.main.async { promise.resolve(KPThemeTransition.begin(at: x.flatMap { x in y.map { CGPoint(x: x, y: $0) } })) }
    }
    AsyncFunction("endThemeTransition") { (duration: Double, promise: Promise) in
      DispatchQueue.main.async { KPThemeTransition.end(duration: duration) { promise.resolve() } }
    }
    Function("setWindowBackground") { (light: String, dark: String) in
      DispatchQueue.main.async { KPThemeTransition.setBackground(light: light, dark: dark) }
    }

    Function("defineThemeColors") { (table: [String: [String: [String]]]) -> Bool in
      KPThemeColors.define(table)
    }
    Function("setThemeColors") { (id: String) in
      KPThemeColors.apply(id)
    }
    Function("setThemeAppearance") { (appearance: String) in
      KPThemeColors.force(appearance)
    }
    AsyncFunction("signalThemeColors") { (promise: Promise) in
      DispatchQueue.main.async { KPThemeColors.signal(); promise.resolve() }
    }

    Function("backgroundWorkDone") { DispatchQueue.main.async { KPBackgroundTime.end() } }

    AsyncFunction("scrollToTop") { (promise: Promise) in
      DispatchQueue.main.async { promise.resolve(KPScrollTop.run()) }
    }
    AsyncFunction("snapshotView") { (id: String, promise: Promise) in
      DispatchQueue.main.async { promise.resolve(KPViewPicture.run(id)) }
    }
    AsyncFunction("snapshotWhole") { (id: String, promise: Promise) in
      DispatchQueue.main.async { promise.resolve(KPViewPicture.whole(id)) }
    }
    AsyncFunction("snapshotPdf") { (id: String, name: String, promise: Promise) in
      DispatchQueue.main.async { promise.resolve(KPViewPicture.pdf(id, name: name)) }
    }
    Function("copyToClipboard") { (text: String) in KPDevice.copy(text) }
    Function("locales") { () -> [String: Any] in KPDevice.locales() }
    AsyncFunction("searchPlaces") { (query: String, lat: Double?, lon: Double?, limit: Int) async throws -> [[String: Any]] in
      try await KPDevice.searchPlaces(query: query, lat: lat, lon: lon, limit: limit)
    }
  }
}

enum KPThemeTransition {
  nonisolated(unsafe) private static var cover: UIView?
  nonisolated(unsafe) private static var generation = 0
  private static let safety: TimeInterval = 2
  private static let safetyFade: TimeInterval = 0.35
  private static let coverTag = 0x4B505448

  private static func sweep(except keep: UIView? = nil) {
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      for window in scene.windows {
        for v in window.subviews where v.tag == coverTag && v !== keep { v.removeFromSuperview() }
      }
    }
  }

  static func keyWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    return scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first
  }

  nonisolated(unsafe) private static var origin: CGPoint?
  private static let loaderDelay: CFTimeInterval = 0.15

  static func begin(at point: CGPoint?) -> Bool {
    guard let window = keyWindow(), let snapshot = window.snapshotView(afterScreenUpdates: false) else { return false }
    sweep()
    cover = nil
    snapshot.tag = coverTag
    snapshot.frame = window.bounds
    snapshot.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    snapshot.isUserInteractionEnabled = true
    snapshot.accessibilityElementsHidden = true
    let at = point ?? CGPoint(x: window.bounds.midX, y: window.bounds.midY)
    origin = at
    snapshot.addSubview(loader(at: at))
    window.addSubview(snapshot)
    cover = snapshot
    generation += 1
    let mine = generation
    DispatchQueue.main.asyncAfter(deadline: .now() + safety) {
      if mine == generation { end(duration: safetyFade) {} }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + safety + 1) {
      if mine == generation || cover == nil { sweep(except: cover) }
    }
    return true
  }

  private static func loader(at point: CGPoint) -> UIView {
    let size: CGFloat = 44
    let disc = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
    disc.frame = CGRect(x: point.x - size / 2, y: point.y - size / 2, width: size, height: size)
    disc.layer.cornerRadius = size / 2
    disc.clipsToBounds = true
    let spinner = UIActivityIndicatorView(style: .medium)
    spinner.center = CGPoint(x: size / 2, y: size / 2)
    spinner.startAnimating()
    disc.contentView.addSubview(spinner)
    disc.layer.opacity = 0
    let appear = CABasicAnimation(keyPath: "opacity")
    appear.fromValue = 0; appear.toValue = 1
    appear.beginTime = CACurrentMediaTime() + loaderDelay
    appear.duration = 0.2
    appear.fillMode = .forwards
    appear.isRemovedOnCompletion = false
    disc.layer.add(appear, forKey: "appear")
    return disc
  }

  static func end(duration: Double, done: @escaping () -> Void) {
    guard let snapshot = cover else { done(); return }
    cover = nil
    generation += 1
    snapshot.isUserInteractionEnabled = false
    snapshot.subviews.forEach { $0.removeFromSuperview() }
    let bounds = snapshot.bounds
    let at = origin ?? CGPoint(x: bounds.midX, y: bounds.midY)
    let radius = [CGPoint(x: bounds.minX, y: bounds.minY), CGPoint(x: bounds.maxX, y: bounds.minY),
                  CGPoint(x: bounds.minX, y: bounds.maxY), CGPoint(x: bounds.maxX, y: bounds.maxY)]
      .map { hypot($0.x - at.x, $0.y - at.y) }.max() ?? 0
    func hole(_ r: CGFloat) -> CGPath {
      let path = UIBezierPath(rect: bounds)
      path.append(UIBezierPath(arcCenter: at, radius: r, startAngle: 0, endAngle: .pi * 2, clockwise: true))
      return path.cgPath
    }
    let mask = CAShapeLayer()
    mask.frame = bounds
    mask.fillRule = .evenOdd
    mask.path = hole(radius)
    snapshot.layer.mask = mask
    var finished = false
    let finish = {
      guard !finished else { return }
      finished = true
      snapshot.removeFromSuperview()
      done()
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + max(0.01, duration) + 0.25) { finish() }
    CATransaction.begin()
    CATransaction.setCompletionBlock { finish() }
    let grow = CABasicAnimation(keyPath: "path")
    grow.fromValue = hole(0.01)
    grow.toValue = hole(radius)
    grow.duration = max(0.01, duration)
    grow.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    mask.add(grow, forKey: "reveal")
    CATransaction.commit()
  }

  static func setBackground(light: String, dark: String) {
    guard let l = color(hex: light), let d = color(hex: dark) else { return }
    let dynamic = UIColor { $0.userInterfaceStyle == .dark ? d : l }
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      for window in scene.windows where isAppWindow(window) {
        window.backgroundColor = dynamic
        window.rootViewController?.view.backgroundColor = dynamic
      }
    }
  }

  static func isAppWindow(_ window: UIWindow) -> Bool {
    let name = NSStringFromClass(type(of: window))
    return name == "UIWindow" || !(name.hasPrefix("UI") || name.hasPrefix("_"))
  }

  static func color(hex: String) -> UIColor? {
    var s = hex.trimmingCharacters(in: .whitespaces)
    if s.hasPrefix("#") { s.removeFirst() }
    if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
    guard s.count == 6 || s.count == 8, let v = UInt64(s, radix: 16) else { return nil }
    let rgba = s.count == 6 ? (v << 8) | 0xFF : v
    return UIColor(red: CGFloat((rgba >> 24) & 0xFF) / 255, green: CGFloat((rgba >> 16) & 0xFF) / 255,
                   blue: CGFloat((rgba >> 8) & 0xFF) / 255, alpha: CGFloat(rgba & 0xFF) / 255)
  }
}

@MainActor
enum KPBackgroundTime {
  private static var task: UIBackgroundTaskIdentifier = .invalid
  private static var deadline: DispatchWorkItem?
  private static let limit: TimeInterval = 25

  static func begin() {
    guard task == .invalid else { return }
    task = UIApplication.shared.beginBackgroundTask(withName: "Kopiyka database") { end() }
    let item = DispatchWorkItem { end() }
    deadline = item
    DispatchQueue.main.asyncAfter(deadline: .now() + limit, execute: item)
  }

  static func end() {
    deadline?.cancel(); deadline = nil
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
