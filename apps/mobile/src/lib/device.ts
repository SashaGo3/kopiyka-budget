import { requireOptionalNativeModule } from "expo-modules-core";

export interface PlaceHit { name: string; address: string; lat: number; lon: number }

interface DeviceLocales { languages: string[]; locale: string; region: string; currency: string }

type DeviceNative = {
  copyToClipboard(text: string): void;
  locales(): DeviceLocales;
  searchPlaces(query: string, lat: number | null, lon: number | null, limit: number): Promise<PlaceHit[]>;
};

const native = requireOptionalNativeModule<Partial<DeviceNative>>("KPBridge");

export function copyToClipboard(text: string): boolean {
  if (typeof native?.copyToClipboard !== "function") return false;
  try { native.copyToClipboard(text); return true; } catch { return false; }
}

export function deviceLocales(): DeviceLocales {
  if (typeof native?.locales === "function") {
    try {
      const l = native.locales();
      if (l && Array.isArray(l.languages) && l.languages.length) return l;
    } catch { }
  }
  let locale = "en-US";
  try { locale = Intl.DateTimeFormat().resolvedOptions().locale || locale; } catch { }
  return { languages: [locale], locale, region: "", currency: "" };
}

export async function searchPlaces(query: string, near?: { lat: number; lon: number } | null, limit = 12): Promise<PlaceHit[]> {
  const q = query.trim();
  if (!q || typeof native?.searchPlaces !== "function") return [];
  try {
    const hits = await native.searchPlaces(q, near?.lat ?? null, near?.lon ?? null, limit);
    return Array.isArray(hits) ? hits.filter((h) => Number.isFinite(h?.lat) && Number.isFinite(h?.lon)) : [];
  } catch { return []; }
}

export const PLACE_SEARCH_AVAILABLE = typeof native?.searchPlaces === "function";
