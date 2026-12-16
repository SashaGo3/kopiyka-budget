import type { ViewStyle } from "react-native";

export const EXTRUDE = {
  control: { x: 3, y: 4 },
  card: { x: 4, y: 5 },
  hero: { x: 5, y: 6 },
} as const;
export type ExtrudeSize = keyof typeof EXTRUDE;

export const PRESS_IN_MS = 90;
export const PRESS_OUT_MS = 160;
export const FLAT_PRESSED_OPACITY = 0.6;
export const REDUCED_PRESS_OPACITY = 0.72;

export function pressTravel(size: ExtrudeSize, reduced: boolean): { x: number; y: number } {
  return reduced ? { x: 0, y: 0 } : EXTRUDE[size];
}

export type RaisedTone = "accent" | "plain" | "danger";
export function raisedRoles(tone: RaisedTone): { face: "tintFill" | "card" | "red"; under: "deep" | "edge"; text: "onTint" | "label" } {
  switch (tone) {
    case "accent": return { face: "tintFill", under: "deep", text: "onTint" };
    case "danger": return { face: "red", under: "edge", text: "onTint" };
    default: return { face: "card", under: "edge", text: "label" };
  }
}

const OUTER_KEYS = new Set([
  "margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "marginHorizontal", "marginVertical", "marginStart", "marginEnd",
  "position", "top", "bottom", "left", "right", "start", "end", "zIndex",
  "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf",
  "width", "minWidth", "maxWidth", "height", "minHeight", "maxHeight",
]);

export function splitPlacement(style: ViewStyle | undefined | null): { outer: ViewStyle; face: ViewStyle } {
  const outer: Record<string, unknown> = {};
  const face: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style ?? {})) (OUTER_KEYS.has(k) ? outer : face)[k] = v;
  if (outer.height != null || outer.minHeight != null || outer.flex != null || outer.flexGrow != null) face.flexGrow = 1;
  if (outer.minHeight != null) face.minHeight = outer.minHeight as number;
  return { outer: outer as ViewStyle, face: face as ViewStyle };
}

export const SWITCH = { width: 51, height: 31, knob: 25, pad: 2, depth: 2, travel: 51 - 25 - 2 * 2 - 2, ms: 180 } as const;

export const TAB_BAR = { pad: 5, itemHeight: 54, maxWidth: 480, downShift: 14, downScale: 0.86, labelShift: 8, labelPad: 10, minSlot: 56 } as const;

export const TAB_BAR_HEIGHT = TAB_BAR.itemHeight + TAB_BAR.pad * 2;

export function tabBarBottom(insetBottom: number): number {
  return Math.max(insetBottom - 8, 12);
}

export function tabBarClearance(insetBottom: number): number {
  return tabBarBottom(insetBottom) + TAB_BAR_HEIGHT + EXTRUDE.card.y;
}

export function tabSlots(inner: number, needs: number[]): number[] {
  const n = needs.length;
  if (!n || inner <= 0) return needs.map(() => 0);
  const total = needs.reduce((a, b) => a + b, 0);
  if (total >= inner) return needs.map((w) => (inner * w) / total);
  const fixed = new Set<number>();
  for (;;) {
    const left = inner - [...fixed].reduce((a, i) => a + (needs[i] ?? 0), 0);
    const share = left / (n - fixed.size);
    const grow = needs.findIndex((w, i) => !fixed.has(i) && w > share);
    if (grow < 0) return needs.map((w, i) => (fixed.has(i) ? w : share));
    fixed.add(grow);
  }
}

export function tabOffsets(slots: number[], pad: number): number[] {
  const out: number[] = [];
  let x = pad;
  for (const w of slots) { out.push(x); x += w; }
  return out;
}

export function tabAt(x: number, offsets: number[]): number {
  "worklet";
  for (let i = offsets.length - 1; i > 0; i--) if (x >= (offsets[i] ?? 0)) return i;
  return 0;
}

export function tabIndicatorX(index: number, slot: number, pad: number): number {
  return pad + Math.max(0, index) * slot;
}
