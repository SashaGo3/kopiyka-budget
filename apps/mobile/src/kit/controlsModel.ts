/**
 * The arithmetic behind the kit's slider, time wheel and grouped list cards, with no React Native in
 * it (test/kit/controls.test.ts). Worklets call these too, so they stay plain functions of numbers.
 */

/** `x` clamped to [min, max] and snapped to the nearest `step` from `min` (floating error rounded off). */
export function snapValue(x: number, min: number, max: number, step: number): number {
  "worklet";
  const n = Math.round((Math.min(max, Math.max(min, x)) - min) / step);
  const v = min + n * step;
  return Math.round(Math.min(max, v) * 1e6) / 1e6;
}

/** The slider value at `px` along a track `width` wide (the thumb's centre travels the whole width). */
export function valueAt(px: number, width: number, min: number, max: number, step: number): number {
  "worklet";
  if (width <= 0) return min;
  return snapValue(min + (px / width) * (max - min), min, max, step);
}

/** Where the thumb's centre sits on a track `width` wide for `value`. */
export function offsetOf(value: number, width: number, min: number, max: number): number {
  "worklet";
  if (max <= min) return 0;
  return ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * width;
}

/** The time wheel's rows: hours 0–23, minutes in `minuteStep`s. */
export function wheelValues(kind: "hour" | "minute", minuteStep = 1): number[] {
  return kind === "hour" ? Array.from({ length: 24 }, (_, i) => i) : Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
}

/** The row a scroll offset rests on. */
export function wheelIndex(offset: number, rowHeight: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(offset / rowHeight)));
}

/** The row nearest `value` (a minute between steps goes to the closest step). */
export function nearestIndex(values: number[], value: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (Math.abs(values[i]! - value) < Math.abs(values[best]! - value)) best = i;
  return best;
}

/** "HH:MM" from hours and minutes. */
export const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
