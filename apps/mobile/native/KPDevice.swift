import Foundation
import MapKit
import UIKit

enum KPDevice {

  static func copy(_ text: String) {
    UIPasteboard.general.string = text
  }

  static func locales() -> [String: Any] {
    let languages = Locale.preferredLanguages
    let current = Locale.current
    let region = current.region?.identifier ?? ""
    return [
      "languages": languages,
      "locale": current.identifier,
      "region": region,
      "currency": current.currency?.identifier ?? "",
    ]
  }

  static func searchPlaces(query: String, lat: Double?, lon: Double?, limit: Int) async throws -> [[String: Any]] {
    let request = MKLocalSearch.Request()
    request.naturalLanguageQuery = query
    request.resultTypes = [.pointOfInterest, .address]
    if let lat, let lon {
      request.region = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: lat, longitude: lon),
        latitudinalMeters: 50_000, longitudinalMeters: 50_000)
    }
    let response = try await MKLocalSearch(request: request).start()
    return response.mapItems.prefix(limit).map { item in
      let p = item.placemark
      return [
        "name": item.name ?? p.name ?? "",
        "address": addressLine(p),
        "lat": p.coordinate.latitude,
        "lon": p.coordinate.longitude,
      ] as [String: Any]
    }
  }

  private static func addressLine(_ p: MKPlacemark) -> String {
    let street = [p.thoroughfare, p.subThoroughfare].compactMap { $0 }.joined(separator: " ")
    return [street.isEmpty ? nil : street, p.locality ?? p.subAdministrativeArea, p.country]
      .compactMap { $0 }
      .filter { !$0.isEmpty }
      .joined(separator: ", ")
  }
}

@MainActor
enum KPScrollTop {
  static func run() -> Bool {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    guard let window = windows.first(where: \.isKeyWindow) ?? windows.first else { return false }
    let screen = window.bounds
    var best: (UIScrollView, CGFloat)?
    func shown(_ v: UIView) -> Bool {
      var cur: UIView? = v
      while let c = cur { if c.isHidden || c.alpha < 0.01 { return false }; cur = c.superview }
      return true
    }
    func walk(_ v: UIView) {
      if let sv = v as? UIScrollView, !(sv is UITextView), sv.scrollsToTop, sv.window === window {
        let frame = sv.convert(sv.bounds, to: window).intersection(screen)
        let area = frame.isNull ? 0 : frame.width * frame.height
        if frame.width >= screen.width * 0.6, area >= screen.width * screen.height * 0.4, area > (best?.1 ?? 0), shown(sv) { best = (sv, area) }
      }
      for s in v.subviews { walk(s) }
    }
    func navigation(of v: UIView) -> UINavigationController? {
      var r: UIResponder? = v
      while let n = r { if let vc = n as? UIViewController, let nav = vc.navigationController { return nav }; r = n.next }
      return nil
    }
    walk(window)
    guard let sv = best?.0 else { return false }
    var top = -sv.adjustedContentInset.top
    if let nav = navigation(of: sv), nav.navigationBar.prefersLargeTitles, nav.topViewController?.navigationItem.largeTitleDisplayMode != .never,
       nav.navigationBar.frame.height < 80 {
      top -= 52
    }
    if abs(sv.contentOffset.y - top) < 1 { return false }
    sv.setContentOffset(CGPoint(x: sv.contentOffset.x, y: top), animated: true)
    return true
  }
}

@MainActor
enum KPViewPicture {
  static func run(_ id: String) -> String? {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    guard let view = windows.lazy.compactMap({ find($0, id) }).first, view.bounds.width > 0, view.bounds.height > 0 else { return nil }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    let image = UIGraphicsImageRenderer(bounds: view.bounds, format: format).image { _ in
      _ = view.drawHierarchy(in: view.bounds, afterScreenUpdates: true)
    }
    guard let data = image.pngData() else { return nil }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("Kopiyka-\(UUID().uuidString.prefix(8)).png")
    do { try data.write(to: url, options: .atomic); return url.absoluteString } catch { return nil }
  }

  static func whole(_ id: String) -> String? {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    guard let view = windows.lazy.compactMap({ find($0, id) }).first, view.bounds.width > 0, view.bounds.height > 0 else { return nil }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    format.opaque = false
    let image = UIGraphicsImageRenderer(bounds: view.bounds, format: format).image { ctx in view.layer.render(in: ctx.cgContext) }
    guard let data = image.pngData() else { return nil }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("Kopiyka-\(UUID().uuidString.prefix(8)).png")
    do { try data.write(to: url, options: .atomic); return url.absoluteString } catch { return nil }
  }

  static func pdf(_ id: String, name: String) -> String? {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    guard let view = windows.lazy.compactMap({ find($0, id) }).first, view.bounds.width > 0, view.bounds.height > 0 else { return nil }
    let data = UIGraphicsPDFRenderer(bounds: view.bounds).pdfData { ctx in
      ctx.beginPage()
      view.layer.render(in: ctx.cgContext)
    }
    let safe = name.components(separatedBy: CharacterSet(charactersIn: "/\\:?%*|\"<>")).joined(separator: " ").trimmingCharacters(in: .whitespaces)
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString.prefix(8).description, isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let url = dir.appendingPathComponent("\(safe.isEmpty ? "Kopiyka" : safe).pdf")
      try data.write(to: url, options: .atomic)
      return url.absoluteString
    } catch { return nil }
  }

  private static func find(_ view: UIView, _ id: String) -> UIView? {
    if view.accessibilityIdentifier == id { return view }
    for sub in view.subviews { if let hit = find(sub, id) { return hit } }
    return nil
  }
}
