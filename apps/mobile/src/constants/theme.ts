import { DynamicColorIOS, Platform, PlatformColor, type ColorValue, type TextStyle, type ViewStyle } from "react-native";
import { DEFAULT_THEME, SYSTEM_FALLBACK, THEMES, THEME_IDS, isHexColor, themeColors, themeOf, toneColors, userColors, type ColorPair, type ColorRole, type Theme, type ThemeId } from "@kopiyka/core";
import { defineThemeColors, type ThemeColorTable } from "@/lib/bridge";
import { t } from "@/i18n";

let current: Theme = THEMES[DEFAULT_THEME];

export function currentTheme(): Theme { return current; }
export function applyThemePalette(id: string | null | undefined): void { current = themeOf(id); }

const isSystem = (v: string) => v.startsWith("@");
const fallback = (v: string, dark: boolean) => (isSystem(v) ? SYSTEM_FALLBACK[v.slice(1)]?.[dark ? 1 : 0] ?? "#00000000" : v);

function plain([light, dark]: ColorPair): ColorValue {
  if (Platform.OS !== "ios") return fallback(light, false);
  if (isSystem(light) && light === dark) return PlatformColor(light.slice(1));
  return DynamicColorIOS({ light: fallback(light, false), dark: fallback(dark, true) });
}

export const Festive = {
  bulbs: ["#FF3346", "#FFD21F", "#2BF06E", "#38BDFF"],
  wire: plain(["#3E5647", "#7C9886"]),
  shine: "#FFFFFFE6",
  core: "#FFFFFF59",
  star: "#F2C14E",
  cap: plain(["#B27F49", "#F2C49B"]),
  pine: plain(["#28604C", "#3E8A66"]),
  trunk: plain(["#7A5233", "#9C6B45"]),
  baubles: ["#E8434A", "#F2C14E", "#F6F0EA", "#8AB4F8"],
} as const;

function table(): ThemeColorTable {
  const out: ThemeColorTable = {};
  for (const id of THEME_IDS) {
    for (const [role, pair] of Object.entries(themeColors(THEMES[id]))) {
      (out[`kp.${role}`] ??= {})[id] = [pair[0], pair[1]];
    }
  }
  return out;
}

export const NAMED_COLORS: boolean = defineThemeColors(table());

const namedCache = new Map<string, ColorValue>();
const named = (name: string): ColorValue => {
  let v = namedCache.get(name);
  if (!v) { v = PlatformColor(name); namedCache.set(name, v); }
  return v;
};

const plainCache = new Map<ThemeId, Record<ColorRole, ColorValue>>();
function plainColors(id: ThemeId): Record<ColorRole, ColorValue> {
  let p = plainCache.get(id);
  if (!p) {
    const c = themeColors(THEMES[id]);
    p = Object.fromEntries(Object.entries(c).map(([k, pair]) => [k, plain(pair)])) as Record<ColorRole, ColorValue>;
    plainCache.set(id, p);
  }
  return p;
}

const role = (r: ColorRole): ColorValue => (NAMED_COLORS ? named(`kp.${r}`) : plainColors(current.id)[r]);

export function layoutColor(theme: ThemeId, r: ColorRole): ColorValue { return plainColors(theme)[r]; }

export const Brand = {
  get bg() { return current.light.bg; }, get bgDark() { return current.dark.bg; },
  get card() { return current.light.card; }, get cardDark() { return current.dark.card; },
  get accent() { return current.light.accent; }, get accentDark() { return current.dark.accent; },
  get border() { return current.light.border; }, get borderDark() { return current.dark.border; },
};

export const C = {
  get label(): ColorValue { return role("label"); },
  get secondary(): ColorValue { return role("secondary"); },
  get tertiary(): ColorValue { return role("tertiary"); },
  get bg(): ColorValue { return role("bg"); },
  get bgGrouped(): ColorValue { return role("bgGrouped"); },
  get card(): ColorValue { return role("card"); },
  get fill(): ColorValue { return role("fill"); },
  get fill2(): ColorValue { return role("fill2"); },
  get separator(): ColorValue { return role("separator"); },
  get tint(): ColorValue { return role("tint"); },
  get tintFill(): ColorValue { return role("tintFill"); },
  get onTint(): ColorValue { return role("onTint"); },
  get red(): ColorValue { return role("red"); },
  get green(): ColorValue { return role("green"); },
  get orange(): ColorValue { return role("orange"); },
  get redSoft(): ColorValue { return role("redSoft"); },
  get greenSoft(): ColorValue { return role("greenSoft"); },
  get orangeSoft(): ColorValue { return role("orangeSoft"); },
  get deep(): ColorValue { return role("deep"); },
  get edge(): ColorValue { return role("edge"); },
  get line(): ColorValue { return role("line"); },
};

interface Tone { fill: ColorValue; glyph: ColorValue }
const tones = new Map<string, Tone>();

export function themeTone(hex: string): Tone {
  if (!isHexColor(hex)) return { fill: hex, glyph: "#FFFFFF" };
  const key = hex.toUpperCase();
  if (NAMED_COLORS) {
    let tone = tones.get(key);
    if (!tone) {
      const fill = `kp.tone.${key.slice(1)}.fill`;
      const glyph = `kp.tone.${key.slice(1)}.glyph`;
      const entries: ThemeColorTable = { [fill]: {}, [glyph]: {} };
      for (const id of THEME_IDS) {
        const c = toneColors(THEMES[id], key);
        entries[fill]![id] = [c.fill[0], c.fill[1]];
        entries[glyph]![id] = [c.glyph[0], c.glyph[1]];
      }
      tone = defineThemeColors(entries) ? { fill: named(fill), glyph: named(glyph) } : plainTone(current.id, key);
      tones.set(key, tone);
    }
    return tone;
  }
  return plainTone(current.id, key);
}
function plainTone(id: ThemeId, hex: string): Tone {
  const k = `${id}:${hex}`;
  let tone = tones.get(k);
  if (!tone) {
    const c = toneColors(THEMES[id], hex);
    tone = { fill: plain(c.fill), glyph: plain(c.glyph) };
    tones.set(k, tone);
  }
  return tone;
}
export const themeHue = (hex: string): ColorValue => themeTone(hex).fill;

export interface UserTone { ink: ColorValue; tile: ColorValue; wash: ColorValue; rim: ColorValue }
const USER_KEYS = ["ink", "tile", "wash", "rim"] as const;
const userTones = new Map<string, UserTone>();

export function userTone(hex: string): UserTone {
  if (!isHexColor(hex)) return { ink: hex, tile: hex, wash: hex, rim: hex };
  const key = hex.slice(0, 7).toUpperCase();
  if (NAMED_COLORS) {
    let tone = userTones.get(key);
    if (!tone) {
      const name = (k: string) => `kp.user.${key.slice(1)}.${k}`;
      const entries: ThemeColorTable = Object.fromEntries(USER_KEYS.map((k) => [name(k), {}]));
      for (const id of THEME_IDS) {
        const u = userColors(THEMES[id], key);
        for (const k of USER_KEYS) entries[name(k)]![id] = [u[k][0], u[k][1]];
      }
      tone = defineThemeColors(entries)
        ? Object.fromEntries(USER_KEYS.map((k) => [k, named(name(k))])) as unknown as UserTone
        : plainUserTone(current.id, key);
      userTones.set(key, tone);
    }
    return tone;
  }
  return plainUserTone(current.id, key);
}
function plainUserTone(id: ThemeId, hex: string): UserTone {
  const k = `${id}:${hex}`;
  let tone = userTones.get(k);
  if (!tone) {
    const u = userColors(THEMES[id], hex);
    tone = Object.fromEntries(USER_KEYS.map((x) => [x, plain(u[x])])) as unknown as UserTone;
    userTones.set(k, tone);
  }
  return tone;
}

export function themed<T extends object>(factory: () => T): T {
  let value: T | null = null;
  let id: ThemeId | null = null;
  const get = (): T => {
    if (value === null || id !== current.id) { value = factory(); id = current.id; }
    return value;
  };
  return new Proxy({} as T, {
    get: (_, key) => Reflect.get(get(), key),
    has: (_, key) => Reflect.has(get(), key),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_, key) => {
      const desc = Reflect.getOwnPropertyDescriptor(get(), key);
      return desc ? { ...desc, configurable: true } : undefined;
    },
  });
}

export const ValueRamp: Readonly<Record<0 | 1 | 2 | 3, ColorValue>> = {
  get 3() { return role("ramp3"); },
  get 2() { return role("ramp2"); },
  get 1() { return role("ramp1"); },
  get 0() { return role("ramp0"); },
};

export const VALUE_LABEL: Readonly<Record<0 | 1 | 2 | 3, string>> = {
  get 3() { return t("ui.value.high"); },
  get 2() { return t("ui.value.medium"); },
  get 1() { return t("ui.value.low"); },
  get 0() { return t("ui.value.none"); },
};

export const SCRIM: ColorValue = "rgba(0,0,0,0.38)";
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const R = { sm: 8, md: 12, card: 14, lg: 18, xl: 26, pill: 999 } as const;

export { EXTRUDE as Extrude, type ExtrudeSize } from "@/kit/press";

export function textDepth(size: "title" | "hero" = "title"): TextStyle {
  return { textShadowColor: C.edge, textShadowOffset: size === "hero" ? { width: 1.5, height: 2.5 } : { width: 1, height: 1.5 }, textShadowRadius: 0 };
}

export const Elevation = Platform.select({
  ios: { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  default: { elevation: 4 },
}) as ViewStyle;

const ROUNDED = Platform.select({ ios: "ui-rounded", default: "normal" });

export const Type = {
  largeTitle: { fontFamily: ROUNDED, fontSize: 34, fontWeight: "700" },
  title: { fontFamily: ROUNDED, fontSize: 22, fontWeight: "700" },
  title3: { fontFamily: ROUNDED, fontSize: 20, fontWeight: "700" },
  headline: { fontFamily: ROUNDED, fontSize: 17, fontWeight: "600" },
  body: { fontFamily: ROUNDED, fontSize: 17, fontWeight: "400" },
  callout: { fontFamily: ROUNDED, fontSize: 15, fontWeight: "600" },
  footnote: { fontSize: 13, fontWeight: "400" },
  caption: { fontFamily: ROUNDED, fontSize: 12, fontWeight: "600" },
  section: { fontFamily: ROUNDED, fontSize: 13, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.4 },
  caption2: { fontFamily: ROUNDED, fontSize: 11, fontWeight: "700" },
} as const satisfies Record<string, TextStyle>;

export const Fonts = {
  mono: Platform.select({ ios: "ui-monospace", default: "monospace" }),
  rounded: Platform.select({ ios: "ui-rounded", default: "normal" }),
};
