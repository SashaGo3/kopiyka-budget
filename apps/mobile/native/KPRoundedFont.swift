import UIKit
import ObjectiveC

/// Teaches React Native's legacy `+[RCTFont updateFont:withFamily:size:weight:style:variant:scaleMultiplier:]`
/// the family `ui-rounded`, which the new renderer's text already knows (RCTFontUtils) and the native
/// navigation headers did not: react-native-screens builds a header's title font through the legacy
/// call, so `headerLargeTitleStyle: { fontFamily: "ui-rounded" }` fell back to the system font. With
/// this the screen titles are SF Rounded like the rest of the app's titles (DESIGN.md rule 3).
///
/// Installed once from `KPBridgeModule`'s `OnCreate`, before the first header is laid out. Any other
/// family goes to the original untouched.
enum KPRoundedFont {
  private static var installed = false

  static func install() {
    guard !installed, let cls = NSClassFromString("RCTFont"), let meta = object_getClass(cls) else { return }
    let sel = NSSelectorFromString("updateFont:withFamily:size:weight:style:variant:scaleMultiplier:")
    guard let method = class_getInstanceMethod(meta, sel) else { return }
    installed = true
    typealias Original = @convention(c) (AnyObject, Selector, UIFont?, NSString?, NSNumber?, NSString?, NSString?, NSArray?, CGFloat) -> UIFont
    let original = unsafeBitCast(method_getImplementation(method), to: Original.self)
    let replacement: @convention(block) (AnyObject, UIFont?, NSString?, NSNumber?, NSString?, NSString?, NSArray?, CGFloat) -> UIFont = {
      me, font, family, size, weight, style, variant, scale in
      guard family as String? == "ui-rounded" else { return original(me, sel, font, family, size, weight, style, variant, scale) }
      let system = original(me, sel, font, nil, size, weight, style, variant, scale)
      guard let rounded = system.fontDescriptor.withDesign(.rounded) else { return system }
      return UIFont(descriptor: rounded, size: system.pointSize)
    }
    method_setImplementation(method, imp_implementationWithBlock(replacement))
  }
}
