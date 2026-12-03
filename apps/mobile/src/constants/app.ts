import Constants from "expo-constants";
import { getLanguage } from "@/i18n";

const cfg = Constants.expoConfig;

export const APP_MARKETING_VERSION = cfg?.version ?? "0.0.0";

export const APP_VERSION = `${APP_MARKETING_VERSION}${cfg?.ios?.buildNumber ? ` (${cfg.ios.buildNumber})` : ""}`;

const SITE = "https://sashago3.github.io/kopiyka-budget/";
const SITE_LANGS = new Set(["uk", "ky"]);

function sitePage(page: string): string {
  const lang = getLanguage();
  return SITE_LANGS.has(lang) ? `${SITE}${lang}/${page}` : `${SITE}${page}`;
}

export function privacyPolicyUrl(): string { return sitePage("privacy.html"); }

export function termsUrl(): string { return sitePage("terms.html"); }
