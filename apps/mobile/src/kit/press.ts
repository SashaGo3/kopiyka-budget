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

/** The tab bar's geometry: a pill `pad` thick around equal slots, and how it shrinks when minimised. */
export const TAB_BAR = { pad: 5, itemHeight: 54, maxWidth: 480, downShift: 14, downScale: 0.86 } as const;

/**
 * Where the chosen tab's indicator sits, from the bar's edge: an absolutely placed child is measured
 * from the edge, not from inside the bar's padding, so the padding is added back.
 */
export function tabIndicatorX(index: number, slot: number, pad: number): number {
  return pad + Math.max(0, index) * slot;
}
