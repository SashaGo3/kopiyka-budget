/**
 * The decisions behind the kit's raised look, as plain functions with no React Native in them, so
 * `test/kit/press.test.ts` can hold them (DESIGN.md rule 11).
 *
 * A raised thing is two layers: the face, and behind it a solid extrusion the same shape, offset
 * down and to the right like the app icon's К. A control slides its face the whole way into the
 * extrusion while it is pressed; a card's never moves.
 */
import type { ViewStyle } from "react-native";

/** How far the extrusion reaches. Mirrors `Extrude` in constants/theme.ts, which re-exports it. */
export const EXTRUDE = {
  control: { x: 3, y: 4 },
  card: { x: 4, y: 5 },
  hero: { x: 5, y: 6 },
} as const;
export type ExtrudeSize = keyof typeof EXTRUDE;

/** Press timing (DESIGN.md rule 10: feedback 70–240 ms, no bounce). */
export const PRESS_IN_MS = 90;
export const PRESS_OUT_MS = 160;
/** What a flat control dims to while pressed (the same as `Tap`'s answer, a little lighter on a filled face). */
export const FLAT_PRESSED_OPACITY = 0.6;
/** What a press dims the face to under Reduce Motion, where nothing travels. */
export const REDUCED_PRESS_OPACITY = 0.72;

/** Where the face goes when pressed: into its extrusion, or nowhere under Reduce Motion. */
export function pressTravel(size: ExtrudeSize, reduced: boolean): { x: number; y: number } {
  return reduced ? { x: 0, y: 0 } : EXTRUDE[size];
}

/**
 * Which colour roles a raised thing is drawn in. Accent-filled (a primary button, a chip that is on)
 * sits on `deep`, the accent taken towards the page like the icon's shadow; anything else on `edge`.
 * A destructive button keeps the red face and takes the plain extrusion: `deep` is the accent's.
 */
export type RaisedTone = "accent" | "plain" | "danger";
export function raisedRoles(tone: RaisedTone): { face: "tint" | "card" | "red"; under: "deep" | "edge"; text: "onTint" | "label" } {
  switch (tone) {
    case "accent": return { face: "tint", under: "deep", text: "onTint" };
    case "danger": return { face: "red", under: "edge", text: "onTint" };
    default: return { face: "card", under: "edge", text: "label" };
  }
}

/**
 * Style keys that place a thing among its neighbours rather than draw it. A raised thing is a
 * wrapper (which takes these) holding the face (which takes the rest): a `marginHorizontal` on the
 * face would pull it off its own extrusion. Everything that sizes the box goes outside too, and the
 * face grows to fill it.
 */
const OUTER_KEYS = new Set([
  "margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "marginHorizontal", "marginVertical", "marginStart", "marginEnd",
  "position", "top", "bottom", "left", "right", "start", "end", "zIndex",
  "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf",
  "width", "minWidth", "maxWidth", "height", "minHeight", "maxHeight",
]);

/** `style` split into what places the raised thing (`outer`) and what draws its face (`face`). */
export function splitPlacement(style: ViewStyle | undefined | null): { outer: ViewStyle; face: ViewStyle } {
  const outer: Record<string, unknown> = {};
  const face: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style ?? {})) (OUTER_KEYS.has(k) ? outer : face)[k] = v;
  // A face with no height of its own fills whatever height the wrapper was given.
  if (outer.height != null || outer.minHeight != null || outer.flex != null || outer.flexGrow != null) face.flexGrow = 1;
  // The face keeps a minimum height too, so text that grows still grows the face rather than spilling.
  if (outer.minHeight != null) face.minHeight = outer.minHeight as number;
  return { outer: outer as ViewStyle, face: face as ViewStyle };
}

/** The switch's geometry and timing: a 51 × 31 track like UISwitch, so rows keep their height. */
export const SWITCH = { width: 51, height: 31, knob: 27, pad: 2, travel: 51 - 27 - 2 * 2, ms: 180 } as const;

/**
 * The tab bar's geometry: a pill `pad` thick around its slots, and how it shrinks when minimised.
 * `labelShift` is how far an icon moves down when the label under it fades, so a shrunk bar holds
 * its icons in the middle; `labelPad` is the room a label keeps either side inside its slot.
 */
export const TAB_BAR = { pad: 5, itemHeight: 54, maxWidth: 480, downShift: 14, downScale: 0.86, labelShift: 8, labelPad: 10, minSlot: 56 } as const;

/** How tall the bar is, face only (its extrusion hangs below). */
export const TAB_BAR_HEIGHT = TAB_BAR.itemHeight + TAB_BAR.pad * 2;

/** Where the bar's face sits above the screen's foot, given the home indicator's inset. */
export function tabBarBottom(insetBottom: number): number {
  return Math.max(insetBottom - 8, 12);
}

/** How much of the screen's foot the bar takes, its extrusion included: what a floating control has to clear. */
export function tabBarClearance(insetBottom: number): number {
  return tabBarBottom(insetBottom) + TAB_BAR_HEIGHT + EXTRUDE.card.y;
}

/**
 * Each tab's width inside the bar. Equal while every label fits its share; a label that does not
 * ("Налаштування") takes what it needs from the others, never pushing one below its own need. If
 * the labels together need more than the bar has, each gets its share in proportion.
 */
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

/** Where each slot starts, from the bar's edge (an absolute child is measured from the edge, outside the padding). */
export function tabOffsets(slots: number[], pad: number): number[] {
  const out: number[] = [];
  let x = pad;
  for (const w of slots) { out.push(x); x += w; }
  return out;
}

/** The slot under a finger at `x` (from the bar's edge), clamped to the first and the last. */
export function tabAt(x: number, offsets: number[]): number {
  "worklet";
  for (let i = offsets.length - 1; i > 0; i--) if (x >= (offsets[i] ?? 0)) return i;
  return 0;
}

/** Where the chosen tab's indicator sits, from the bar's edge, with equal slots. */
export function tabIndicatorX(index: number, slot: number, pad: number): number {
  return pad + Math.max(0, index) * slot;
}
