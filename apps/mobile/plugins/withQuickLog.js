const { withAppDelegate } = require("expo/config-plugins");

const MARK = "// kopiyka:quick-log";

function swap(src, find, replace, what) {
  if (!src.includes(find)) {
    console.warn(`withQuickLog: could not patch ${what} — AppDelegate.swift no longer matches. The "${"dev.kopiyka.log"}" quick action stays off.`);
    return src;
  }
  return src.replace(find, replace);
}

module.exports = (config) =>
  withAppDelegate(config, (c) => {
    let src = c.modResults.contents;
    if (src.includes(MARK)) return c;

    if (!src.includes("// kopiyka:scene-lifecycle")) src = swap(src,
      "    let delegate = ReactNativeDelegate()",
      `    ${MARK} — a launch by the "${"dev.kopiyka.log"}" quick action gets kopiyka://log put into the launch options.\n` +
      "    let kpLaunchOptions = KPQuickLog.launchOptions(for: launchOptions)\n" +
      "    let delegate = ReactNativeDelegate()",
      "launch options");

    if (!src.includes("// kopiyka:scene-lifecycle")) src = swap(src, "      launchOptions: launchOptions)", "      launchOptions: kpLaunchOptions)", "startReactNative");

    src = swap(src,
      "    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)",
      `    if KPQuickLog.handleOpen(url: url) { return true }   ${MARK}\n` +
      "    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)",
      "open URL");

    src = swap(src,
      "  // Universal Links",
      `  ${MARK} — home-screen quick action\n` +
      "#if os(iOS)\n" +
      "  public override func application(\n" +
      "    _ application: UIApplication,\n" +
      "    performActionFor shortcutItem: UIApplicationShortcutItem,\n" +
      "    completionHandler: @escaping (Bool) -> Void\n" +
      "  ) {\n" +
      "    if let url = KPQuickLog.handleShortcut(shortcutItem) {\n" +
      "      completionHandler(RCTLinkingManager.application(application, open: url, options: [:]))\n" +
      "      return\n" +
      "    }\n" +
      "    super.application(application, performActionFor: shortcutItem, completionHandler: completionHandler)\n" +
      "  }\n" +
      "#endif\n\n" +
      "  // Universal Links",
      "quick action");

    c.modResults.contents = src;
    return c;
  });
