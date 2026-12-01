import Constants from "expo-constants";
import { getLanguage } from "@/i18n";

const cfg = Constants.expoConfig;

/** "0.1.0" — the marketing version alone, which is what release notes are keyed by. */
export const APP_MARKETING_VERSION = cfg?.version ?? "0.0.0";

/** "0.1.0 (13)" — the marketing version with the build number, as TestFlight and the App Store show it. */
export const APP_VERSION = `${APP_MARKETING_VERSION}${cfg?.ios?.buildNumber ? ` (${cfg.ios.buildNumber})` : ""}`;

const SITE = "https://sashago3.github.io/kopiyka-budget/";
/** Languages the site has its own folder for (site/build.mjs `LANGS`); any other reads the English page. */
const SITE_LANGS = new Set(["uk", "ky"]);

function sitePage(page: string): string {
  const lang = getLanguage();
  return SITE_LANGS.has(lang) ? `${SITE}${lang}/${page}` : `${SITE}${page}`;
}

/**
 * The privacy policy App Store Connect links to — the same page, reachable from Settings → About
 * (Apple 5.1.1(i)) — in the app's language. A function, so it follows a language changed in Settings.
 */
export function privacyPolicyUrl(): string { return sitePage("privacy.html"); }

/**
 * The Terms of Use, beside the policy in Settings → About. Standard terms bind a consumer only if
 * they were made available to them (Polish Civil Code art. 384), so they are one tap away in the app.
 */
export function termsUrl(): string { return sitePage("terms.html"); }
