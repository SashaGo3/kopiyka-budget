import UIKit
import ObjectiveC

enum KPLargeTitle {
  static let smallest: CGFloat = 0.5
  private static var installed = false
  private static var baseKey = 0
  private static var appliedKey = 0

  static func install() {
    guard !installed else { return }
    let original = #selector(UINavigationBar.layoutSubviews)
    let replacement = #selector(UINavigationBar.kp_layoutSubviews)
    guard let a = class_getInstanceMethod(UINavigationBar.self, original),
          let b = class_getInstanceMethod(UINavigationBar.self, replacement) else { return }
    installed = true
    method_exchangeImplementations(a, b)
  }

  static func scale(needed: CGFloat, available: CGFloat) -> CGFloat {
    guard needed > available, needed > 0, available > 0 else { return 1 }
    return max(smallest, available / needed)
  }

  static func fit(_ bar: UINavigationBar) {
    guard bar.prefersLargeTitles, let item = bar.topItem, item.largeTitleDisplayMode != .never,
          let title = item.title, !title.isEmpty else { return }
    let appearance = item.scrollEdgeAppearance ?? bar.scrollEdgeAppearance ?? bar.standardAppearance
    let current = appearance.largeTitleTextAttributes[.font] as? UIFont ?? UIFont.preferredFont(forTextStyle: .largeTitle)
    let applied = objc_getAssociatedObject(item, &appliedKey) as? UIFont
    let base = applied == current ? (objc_getAssociatedObject(item, &baseKey) as? UIFont ?? current) : current
    let needed = ceil((title as NSString).size(withAttributes: [.font: base]).width)
    let available = bar.bounds.width - bar.layoutMargins.left - bar.layoutMargins.right
    let font = base.withSize(floor(base.pointSize * scale(needed: needed, available: available)))
    guard font != current else { return }
    objc_setAssociatedObject(item, &baseKey, base, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    objc_setAssociatedObject(item, &appliedKey, font, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    func shrunk(_ a: UINavigationBarAppearance?) -> UINavigationBarAppearance? {
      guard let copy = a?.copy() else { return nil }
      copy.largeTitleTextAttributes[.font] = font
      return copy
    }
    item.scrollEdgeAppearance = shrunk(item.scrollEdgeAppearance ?? bar.scrollEdgeAppearance ?? bar.standardAppearance)
    item.standardAppearance = shrunk(item.standardAppearance ?? bar.standardAppearance)
    if let compact = item.compactScrollEdgeAppearance ?? bar.compactScrollEdgeAppearance { item.compactScrollEdgeAppearance = shrunk(compact) }
  }
}

extension UINavigationBar {
  @objc func kp_layoutSubviews() {
    self.kp_layoutSubviews()
    KPLargeTitle.fit(self)
  }
}
