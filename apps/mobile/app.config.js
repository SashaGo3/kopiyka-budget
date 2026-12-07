const languages = require("./locales/languages.json");

module.exports = ({ config }) => {
  const teamId = process.env.APPLE_TEAM_ID;
  return {
    ...config,
    locales: Object.fromEntries(languages.map((l) => [l, `./locales/${l}.json`])),
    ios: {
      ...config.ios,
      ...(teamId ? { appleTeamId: teamId } : {}),
      infoPlist: { ...config.ios.infoPlist, CFBundleDevelopmentRegion: "en", CFBundleLocalizations: languages },
    },
    plugins: [...config.plugins, ["./plugins/withLocalizations", { languages }]],
  };
};
