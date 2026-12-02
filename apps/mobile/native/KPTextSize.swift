import UIKit
import ObjectiveC

/// The largest text size the app draws at: the phone's own setting up to Accessibility Medium (about
/// 1.8×), and that for anything larger. React Native scales every text by the multiplier it reads off
/// `UIApplication.preferredContentSizeCategory` (RCTFontSizeMultiplier, RCTAccessibilityManager),
/// and at the three largest sizes (2.6–3.6×) rows, cards and the tab bar could not hold their words —
/// titles broke letter by letter (2026-12-02). Capping the one value they all read keeps every screen
/// in step, `useWindowDimensions().fontScale` included. DESIGN.md rule 9.
///
/// Installed once from `KPBridgeModule`'s `OnCreate`, before the first surface is laid out.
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
  /// After `install` this *is* `preferredContentSizeCategory`, and reading `kp_…` reaches the original.
  @objc var kp_preferredContentSizeCategory: UIContentSizeCategory {
    let system = self.kp_preferredContentSizeCategory
    return system > KPTextSize.largest ? KPTextSize.largest : system
  }
}
