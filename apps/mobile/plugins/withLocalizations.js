const fs = require("fs");
const path = require("path");
const { withDangerousMod, withXcodeProject, IOSConfig } = require("expo/config-plugins");

const FILE = "Localizable.xcstrings";

module.exports = (config, { languages }) => {
  config = withDangerousMod(config, ["ios", (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    try { fs.unlinkSync(path.join(c.modRequest.platformProjectRoot, name, FILE)); } catch { }
    return c;
  }]);
  return withXcodeProject(config, (c) => {
    const project = c.modResults;
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    removeStale(project, `${name}/${FILE}`);
    for (const l of languages) project.addKnownRegion(l);
    return c;
  });
};

function removeStale(project, stale) {
  const objects = project.hash.project.objects;
  const unq = (v) => String(v ?? "").replace(/"/g, "");
  const refs = new Set(Object.entries(objects.PBXFileReference ?? {})
    .filter(([k, r]) => !k.endsWith("_comment") && unq(r.path) === stale).map(([k]) => k));
  if (refs.size === 0) return;
  const builds = new Set(Object.entries(objects.PBXBuildFile ?? {})
    .filter(([k, b]) => !k.endsWith("_comment") && refs.has(b.fileRef)).map(([k]) => k));
  const drop = (section, keys) => {
    for (const k of keys) { delete objects[section][k]; delete objects[section][`${k}_comment`]; }
  };
  drop("PBXFileReference", refs);
  drop("PBXBuildFile", builds);
  for (const section of ["PBXGroup", "PBXResourcesBuildPhase"]) {
    for (const [k, o] of Object.entries(objects[section] ?? {})) {
      if (k.endsWith("_comment")) continue;
      const list = o.children ?? o.files;
      if (!list) continue;
      const kept = list.filter((e) => !refs.has(e.value) && !builds.has(e.value));
      if (o.children) o.children = kept; else o.files = kept;
    }
  }
}
