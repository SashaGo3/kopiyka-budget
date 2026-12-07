const fs = require("fs");
const path = require("path");
const { withDangerousMod, withXcodeProject, IOSConfig } = require("expo/config-plugins");

const PREFIX = "AppIcon-";
const SOURCE = "assets/icons";

function iconIds(projectRoot) {
  const dir = path.join(projectRoot, SOURCE);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".png"))
    .map((f) => f.slice(0, -4))
    .sort();
}

const contents = (file) => JSON.stringify({
  images: [{ filename: file, idiom: "universal", platform: "ios", size: "1024x1024" }],
  info: { author: "kopiyka", version: 1 },
}, null, 2) + "\n";

module.exports = (config) => {
  config = withDangerousMod(config, ["ios", (c) => {
    const { projectRoot, platformProjectRoot } = c.modRequest;
    const name = IOSConfig.XcodeUtils.getProjectName(projectRoot);
    const catalog = path.join(platformProjectRoot, name, "Images.xcassets");
    fs.mkdirSync(catalog, { recursive: true });
    const ids = iconIds(projectRoot);
    const wanted = new Set(ids.map((id) => `${PREFIX}${id}.appiconset`));
    for (const entry of fs.readdirSync(catalog)) {
      if (entry.startsWith(PREFIX) && entry.endsWith(".appiconset") && !wanted.has(entry)) {
        fs.rmSync(path.join(catalog, entry), { recursive: true, force: true });
      }
    }
    for (const id of ids) {
      const set = path.join(catalog, `${PREFIX}${id}.appiconset`);
      fs.rmSync(set, { recursive: true, force: true });
      fs.mkdirSync(set, { recursive: true });
      fs.copyFileSync(path.join(projectRoot, SOURCE, `${id}.png`), path.join(set, `${id}.png`));
      fs.writeFileSync(path.join(set, "Contents.json"), contents(`${id}.png`));
    }
    return c;
  }]);

  return withXcodeProject(config, (c) => {
    const project = c.modResults;
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    const ids = iconIds(c.modRequest.projectRoot);
    const [, target] = IOSConfig.Target.findNativeTargetByName(project, name);
    const configs = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, target.buildConfigurationList);
    for (const [, cfg] of configs) {
      const settings = cfg.buildSettings;
      if (!settings) continue;
      if (ids.length === 0) {
        delete settings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES;
        continue;
      }
      settings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES = `"${ids.map((id) => PREFIX + id).join(" ")}"`;
    }
    return c;
  });
};
