export interface Language {
  code: string;
  name: string;
  english: string;
  flag: string;
  locale: string;
  appStore: string | null;
}

export type Output = "ts" | "swift" | "android" | "expo" | "site" | "store" | "demo";

export const config = {
  source: "en",
  languages: [
    { code: "en", name: "English", english: "English", flag: "🇬🇧", locale: "en-GB", appStore: "en-US" },
    { code: "uk", name: "Українська", english: "Ukrainian", flag: "🇺🇦", locale: "uk-UA", appStore: "uk" },
    { code: "ky", name: "Кыргызча", english: "Kyrgyz", flag: "🇰🇬", locale: "ky-KG", appStore: null },
  ] satisfies Language[],
  outputs: {
    native: ["swift", "android"],
    preset: ["ts", "swift"],
    system: ["expo"],
    site: ["site"],
    store: ["store"],
    demo: ["demo"],
  } as Record<string, Output[]>,
};

export function outputsOf(namespace: string): Output[] {
  return config.outputs[namespace] ?? ["ts"];
}
