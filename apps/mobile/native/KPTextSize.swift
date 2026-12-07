import UIKit
import ObjectiveC

enum KPTextSize {
  static let largest = UIContentSizeCategory.accessibilityMedium
  private static var installed = false

  static func install() {
    guard !installed else { return }
    let original = #selector(getter: UIApplication.preferredContentSizeCategory)
    let replacement = #selector(getter: UIApplication.kp_preferredContentSizeCategory)
    guard let a = class_getInstanceMethod(UIApplication.self, original),
          let b = class_getInstanceMethod(UIApplication.self, replacement) else { return }
    installed = true
    method_exchangeImplementations(a, b)
  }
}

extension UIApplication {
  @objc var kp_preferredContentSizeCategory: UIContentSizeCategory {
    let system = self.kp_preferredContentSizeCategory
    return system > KPTextSize.largest ? KPTextSize.largest : system
  }
}
