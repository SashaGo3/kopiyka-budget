import { DEFAULT_THEME, THEMES, THEME_IDS, type ExtraHue, type Theme, type ThemeId, type ThemeSide } from "./themes";

export type ColorRole =
  | "label" | "secondary" | "tertiary"
  | "bg" | "bgGrouped" | "card" | "fill" | "fill2" | "separator"
  | "tint" | "tintFill" | "onTint"
  | "red" | "green" | "orange" | "redSoft" | "greenSoft" | "orangeSoft"
  | "ramp0" | "ramp1" | "ramp2" | "ramp3"
  | "deep" | "edge" | "line";

export type ColorPair = readonly [string, string];

export const SYSTEM_FALLBACK: Record<string, ColorPair> = {
  tertiarySystemFill: ["#7676801F", "#7676803D"],
  secondarySystemFill: ["#78788029", "#78788052"],
  separator: ["#3C3C434A", "#54545899"],
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function mixHex(a: string, b: string, amount: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + ((y[i] ?? v) - v) * amount).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function withAlpha(hex: string, a: number): string {
  return `${hex.slice(0, 7)}${Math.round(a * 255).toString(16).padStart(2, "0")}`.toUpperCase();
}

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function apca(text: string, bg: string): number {
  const y = (hex: string) => { const [r, g, b] = rgb(hex).map((v) => (v / 255) ** 2.4) as [number, number, number]; return 0.2126729 * r + 0.7151522 * g + 0.072175 * b; };
  const clamp = (v: number) => (v > 0.022 ? v : v + (0.022 - v) ** 1.414);
  const t = clamp(y(text)), b = clamp(y(bg));
  if (Math.abs(b - t) < 0.0005) return 0;
  const s = b > t ? (b ** 0.56 - t ** 0.57) * 1.14 : (t ** 0.62 - b ** 0.65) * 1.14;
  return s < 0.1 ? 0 : (s - 0.027) * 100;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function oklch(hex: string): { l: number; c: number; h: number } {
  const [r, g, b] = rgb(hex).map((v) => toLinear(v / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

export function fromOklch(l: number, c: number, h: number): string {
  for (let chroma = c; ; chroma = Math.max(0, chroma - 0.002)) {
    const A = chroma * Math.cos(h), B = chroma * Math.sin(h);
    const x = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const y = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const z = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const out = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
    if (chroma === 0 || out.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return `#${out.map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
    }
  }
}

export const MIN_CHROMA = 0.16;
const GREY_CHROMA = 0.03;

export function vivid(hex: string, min = MIN_CHROMA): string {
  const o = oklch(hex);
  return o.c >= min || o.c < GREY_CHROMA ? hex : fromOklch(o.l, min, o.h);
}

export function inBand(fg: string, backgrounds: string[], lo: number, hi: number, dark: boolean): string {
  const weakest = (c: string) => Math.min(...backgrounds.map((b) => apca(c, b)));
  const strongest = (c: string) => apca(c, backgrounds[backgrounds.length - 1]!);
  const o = oklch(fg);
  const at = (to: number, step: number) => fromOklch(o.l + (to - o.l) * (step / 100), o.c, o.h);
  if (weakest(fg) < lo) {
    for (let step = 1; step <= 100; step++) { const c = at(dark ? 1 : 0, step); if (weakest(c) >= lo) return c; }
    return dark ? "#FFFFFF" : "#000000";
  }
  if (strongest(fg) > hi) {
    const page = oklch(backgrounds[0]!).l;
    for (let step = 1; step <= 100; step++) { const c = at(page, step); if (strongest(c) <= hi) return weakest(c) >= lo ? c : at(page, step - 1); }
  }
  return fg;
}

export function legible(fg: string, backgrounds: string[], min: number, dark: boolean): string {
  const worst = (c: string) => Math.min(...backgrounds.map((b) => contrast(c, b)));
  if (worst(fg) >= min) return fg;
  const towards = dark ? "#FFFFFF" : "#000000";
  for (let step = 1; step <= 40; step++) {
    const c = mixHex(fg, towards, step / 40);
    if (worst(c) >= min) return c;
  }
  return towards;
}

function apart(from: string, to: string, against: string, min: number): string {
  if (contrast(from, against) >= min) return from;
  for (let step = 1; step <= 40; step++) {
    const c = mixHex(from, to, step / 40);
    if (contrast(c, against) >= min) return c;
  }
  return to;
}

export const TEXT_MIN = { label: 15, secondary: 8.5, tertiary: 6, coloured: 6 } as const;
export const LABEL_MIN_DARK = 13.5;
export const TEXT_LC = {
  label: { lo: 92, hi: 110, loDark: 97, hiDark: 104 },
  secondary: { lo: 80, hi: 88 },
  tertiary: { lo: 68, hi: 75 },
  coloured: { lo: 64, hi: 85, loDark: 52, hiDark: 85 },
} as const;
export const ICON_MIN = 4.5;
export const ICON_LC = 60;
export const ON_ACCENT_MIN = 4.5;
export const SURFACE_MIN = { card: 1.12, separator: 1.45 } as const;

export const EXTRUSION = { deep: 0.58, deepFill: 0.4, edgeLight: 0.2, edgeDark: 0.14 } as const;

function surfaces(s: ThemeSide, dark: boolean): { bg: string; card: string; border: string } {
  const bg = dark ? s.bg : apart(s.bg, s.text, s.card, SURFACE_MIN.card);
  const card = dark ? apart(s.card, s.text, s.bg, SURFACE_MIN.card) : s.card;
  const border = apart(s.border, s.text, card, SURFACE_MIN.separator);
  return { bg, card, border };
}

function side(theme: Theme, s: ThemeSide, dark: boolean): Record<ColorRole, string> {
  const native = theme.id === DEFAULT_THEME;
  const { bg, card, border } = surfaces(s, dark);
  const grounds = native ? [s.bg, s.card] : [bg, card];
  const band = (fg: string, b: { lo: number; hi: number; loDark?: number; hiDark?: number }) =>
    inBand(fg, grounds, dark ? b.loDark ?? b.lo : b.lo, dark ? b.hiDark ?? b.hi : b.hi, dark);
  const accentText = band(s.accent, TEXT_LC.coloured);
  const weakened = contrast(s.accent, grounds[0]!) > contrast(accentText, grounds[0]!);
  const tint = s.fill ? accentText : weakened ? s.accent : contrast(s.onAccent, accentText) >= ON_ACCENT_MIN ? accentText : s.accent;
  const fill = native ? "@tertiarySystemFill" : withAlpha(s.text, dark ? 0.16 : 0.09);
  return {
    label: band(s.text, TEXT_LC.label),
    secondary: band(s.muted, TEXT_LC.secondary),
    tertiary: band(mixHex(s.muted, s.bg, 0.35), TEXT_LC.tertiary),
    bg: native ? s.bg : bg,
    bgGrouped: native ? s.bg : bg,
    card: native ? s.card : card,
    fill,
    fill2: native ? "@secondarySystemFill" : withAlpha(s.text, dark ? 0.24 : 0.14),
    separator: native ? "@separator" : border,
    tint,
    tintFill: s.fill ?? tint,
    onTint: s.onAccent,
    red: band(vivid(s.red), TEXT_LC.coloured),
    green: band(vivid(s.green), TEXT_LC.coloured),
    orange: band(vivid(s.orange), TEXT_LC.coloured),
    redSoft: withAlpha(vivid(s.red), dark ? 0.22 : 0.16),
    greenSoft: withAlpha(vivid(s.green), dark ? 0.22 : 0.16),
    orangeSoft: withAlpha(vivid(s.orange), dark ? 0.24 : 0.18),
    ramp3: s.accent,
    ramp2: mixHex(s.accent, card, 0.35),
    ramp1: mixHex(s.accent, card, 0.68),
    ramp0: fill,
    deep: s.fill ? mixHex(s.fill, s.bg, EXTRUSION.deepFill) : mixHex(s.accent, s.bg, EXTRUSION.deep),
    edge: mixHex(border, s.text, dark ? EXTRUSION.edgeDark : EXTRUSION.edgeLight),
    line: border,
  };
}

const cache = new Map<ThemeId, Record<ColorRole, ColorPair>>();

export function themeColors(theme: Theme): Record<ColorRole, ColorPair> {
  let out = cache.get(theme.id);
  if (!out) {
    const l = side(theme, theme.light, false);
    const d = side(theme, theme.dark, true);
    out = Object.fromEntries((Object.keys(l) as ColorRole[]).map((k) => [k, [l[k], d[k]] as const])) as Record<ColorRole, ColorPair>;
    cache.set(theme.id, out);
  }
  return out;
}

export function allThemeColors(): Record<ThemeId, Record<ColorRole, ColorPair>> {
  return Object.fromEntries(THEME_IDS.map((id) => [id, themeColors(THEMES[id])])) as Record<ThemeId, Record<ColorRole, ColorPair>>;
}

type HueRole = "red" | "orange" | "green" | "accent" | "muted";

function hsl(hex: string): { h: number; s: number } | null {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d === 0) return { h: 0, s: 0 };
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return { h, s };
}

function hueRole(hex: string): HueRole {
  const c = hsl(hex)!;
  if (c.s < 0.2) return "muted";
  if (c.h >= 330 || c.h < 15) return "red";
  if (c.h < 70) return "orange";
  if (c.h < 180) return "green";
  return "accent";
}

function extraHue(hex: string): ExtraHue | null {
  const c = hsl(hex)!;
  if (c.s < 0.2) return null;
  if (c.h >= 320 && c.h < 355) return "pink";
  if (c.h >= 40 && c.h < 70) return "yellow";
  if (c.h >= 160 && c.h < 200) return "teal";
  if (c.h >= 200 && c.h < 235) return "blue";
  if (c.h >= 235 && c.h < 320) return "purple";
  return null;
}

const glyphOn = (fill: string, s: ThemeSide) => (contrast("#FFFFFF", fill) >= contrast(s.bg, fill) ? "#FFFFFF" : s.bg);

export const isHexColor = (v: string) => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v);

export function toneColors(theme: Theme, hex: string): { fill: ColorPair; glyph: ColorPair } {
  if (theme.id === DEFAULT_THEME || !isHexColor(hex)) return { fill: [hex, hex], glyph: ["#FFFFFF", "#FFFFFF"] };
  const role = hueRole(hex);
  const extra = extraHue(hex);
  const own = (s: ThemeSide) => (extra ? s.hues?.[extra] : undefined);
  const base = (s: ThemeSide) => { const c = own(s) ?? (role === "muted" ? s.muted : s[role]); return role === "muted" && !own(s) ? c : vivid(c); };
  const glyph = (s: ThemeSide) => (!own(s) && role === "accent" ? s.onAccent : glyphOn(base(s), s));
  const fill = (s: ThemeSide) => {
    const g = glyph(s);
    const from = base(s);
    if (apca(g, from) >= ICON_LC) return from;
    const to = luminance(g) > 0.5 ? "#000000" : "#FFFFFF";
    for (let step = 1; step <= 80; step++) { const c = mixHex(from, to, step / 80); if (apca(g, c) >= ICON_LC) return c; }
    return to;
  };
  return { fill: [fill(theme.light), fill(theme.dark)], glyph: [glyph(theme.light), glyph(theme.dark)] };
}

export const USER_ALPHA = { tile: [0.16, 0.25], wash: [0.1, 0.14], rim: [0.3, 0.34] } as const;

export function userColors(theme: Theme, hex: string): { ink: ColorPair; tile: ColorPair; wash: ColorPair; rim: ColorPair } {
  const c = themeColors(theme);
  const ink = ([0, 1] as const).map((side) => {
    if (!isHexColor(hex)) return hex;
    const card = c.card[side].slice(0, 7);
    const b = TEXT_LC.coloured;
    return isHexColor(card) ? inBand(hex.slice(0, 7), [card], side ? b.loDark : b.lo, side ? b.hiDark : b.hi, side === 1) : hex;
  }) as unknown as ColorPair;
  const a = (k: keyof typeof USER_ALPHA) => ([0, 1] as const).map((side) => (isHexColor(ink[side]) ? withAlpha(ink[side], USER_ALPHA[k][side]) : ink[side])) as unknown as ColorPair;
  return { ink, tile: a("tile"), wash: a("wash"), rim: a("rim") };
}
