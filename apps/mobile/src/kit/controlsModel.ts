export function snapValue(x: number, min: number, max: number, step: number): number {
  "worklet";
  const n = Math.round((Math.min(max, Math.max(min, x)) - min) / step);
  const v = min + n * step;
  return Math.round(Math.min(max, v) * 1e6) / 1e6;
}

export function valueAt(px: number, width: number, min: number, max: number, step: number): number {
  "worklet";
  if (width <= 0) return min;
  return snapValue(min + (px / width) * (max - min), min, max, step);
}

export function offsetOf(value: number, width: number, min: number, max: number): number {
  "worklet";
  if (max <= min) return 0;
  return ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * width;
}

export function wheelValues(kind: "hour" | "minute", minuteStep = 1): number[] {
  return kind === "hour" ? Array.from({ length: 24 }, (_, i) => i) : Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
}

export function wheelIndex(offset: number, rowHeight: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(offset / rowHeight)));
}

export function nearestIndex(values: number[], value: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (Math.abs(values[i]! - value) < Math.abs(values[best]! - value)) best = i;
  return best;
}

export const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
