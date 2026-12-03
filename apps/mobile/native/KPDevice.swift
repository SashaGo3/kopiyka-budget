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
