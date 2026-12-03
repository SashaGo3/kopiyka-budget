const fs = require("fs");
const { withFinalizedMod, IOSConfig } = require("expo/config-plugins");

const PHASE = "[Kopiyka] Strip dev-launcher keys from non-Debug builds";

const SCRIPT = `
if [ "$CONFIGURATION" != "Debug" ]; then
  PLIST="\${TARGET_BUILD_DIR}/\${INFOPLIST_PATH}"
  if [ -f "$PLIST" ]; then
    DESC=$(/usr/libexec/PlistBuddy -c "Print :NSLocalNetworkUsageDescription" "$PLIST" 2>/dev/null || true)
    if echo "$DESC" | grep -q "Expo Dev Launcher"; then
      /usr/libexec/PlistBuddy -c "Delete :NSLocalNetworkUsageDescription" "$PLIST"
    fi
    COUNT=$(/usr/libexec/PlistBuddy -c "Print :NSBonjourServices" "$PLIST" 2>/dev/null | grep -c "^    " || true)
    i=$((COUNT - 1))
    while [ "$i" -ge 0 ]; do
      SVC=$(/usr/libexec/PlistBuddy -c "Print :NSBonjourServices:$i" "$PLIST" 2>/dev/null || true)
      if echo "$SVC" | grep -q "_expo._tcp"; then /usr/libexec/PlistBuddy -c "Delete :NSBonjourServices:$i" "$PLIST"; fi
      i=$((i - 1))
    done
    LEFT=$(/usr/libexec/PlistBuddy -c "Print :NSBonjourServices" "$PLIST" 2>/dev/null | grep -c "^    " || true)
    if [ "$LEFT" -eq 0 ]; then /usr/libexec/PlistBuddy -c "Delete :NSBonjourServices" "$PLIST" 2>/dev/null || true; fi
  fi
fi
`;

module.exports = function withReleasePlistCleanup(config) {
  return withFinalizedMod(config, [
    "ios",
    async (config) => {
      const project = IOSConfig.XcodeUtils.getPbxproj(config.modRequest.projectRoot);
      const target = project.getFirstTarget();
      const phases = project.hash.project.objects.PBXShellScriptBuildPhase ?? {};
      let uuid = Object.keys(phases).find((k) => phases[k] && typeof phases[k] === "object" && phases[k].name === `"${PHASE}"`);
      if (!uuid) {
        const added = project.addBuildPhase([], "PBXShellScriptBuildPhase", PHASE, target.uuid, {
          shellPath: "/bin/sh",
          shellScript: SCRIPT,
          inputPaths: ['"$(TARGET_BUILD_DIR)/$(INFOPLIST_PATH)"'],
        });
        uuid = added.uuid;
        project.hash.project.objects.PBXShellScriptBuildPhase[uuid].alwaysOutOfDate = 1;
      }
      const list = project.hash.project.objects.PBXNativeTarget[target.uuid].buildPhases;
      const i = list.findIndex((e) => e.value === uuid);
      if (i >= 0 && i !== list.length - 1) list.push(...list.splice(i, 1));
      fs.writeFileSync(project.filepath, project.writeSync());
      return config;
    },
  ]);
};
