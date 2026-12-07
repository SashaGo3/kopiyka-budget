export const LOG_X = ["left", "center", "right"] as const;
export const LOG_Y = ["low", "high"] as const;
export type LogSpot = { x: (typeof LOG_X)[number]; y: (typeof LOG_Y)[number] };
export const DEFAULT_LOG_SPOT: LogSpot = { x: "right", y: "low" };

export function parseLogSpot(v: string | null | undefined): LogSpot {
  const [x, y] = (v ?? "").split("-");
  return (LOG_X as readonly string[]).includes(x ?? "") && (LOG_Y as readonly string[]).includes(y ?? "")
    ? { x: x as LogSpot["x"], y: y as LogSpot["y"] } : DEFAULT_LOG_SPOT;
}
export const logSpotKey = (s: LogSpot) => `${s.x}-${s.y}`;

export type LogRoom = { width: number; bottom: number; lift: number; edge: number; size: number };

export function logSpotPoint(s: LogSpot, r: LogRoom): { x: number; y: number } {
  "worklet";
  const maxX = Math.max(r.edge, r.width - r.edge - r.size);
  const x = s.x === "left" ? r.edge : s.x === "right" ? maxX : Math.max(r.edge, (r.width - r.size) / 2);
  const y = Math.max(0, s.y === "low" ? r.bottom : r.bottom - r.lift);
  return { x, y };
}

export function clampLogPoint(p: { x: number; y: number }, r: LogRoom): { x: number; y: number } {
  "worklet";
  const maxX = Math.max(r.edge, r.width - r.edge - r.size);
  const top = Math.max(0, r.bottom - r.lift);
  return { x: Math.min(maxX, Math.max(r.edge, p.x)), y: Math.min(r.bottom, Math.max(top, p.y)) };
}

export function nearestLogSpot(p: { x: number; y: number }, r: LogRoom): LogSpot {
  let best = DEFAULT_LOG_SPOT, d = Infinity;
  for (const x of LOG_X) for (const y of LOG_Y) {
    const q = logSpotPoint({ x, y }, r);
    const dd = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (dd < d) { d = dd; best = { x, y }; }
  }
  return best;
}

export function stepLogSpot(s: LogSpot, dir: "left" | "right" | "up" | "down"): LogSpot {
  const i = LOG_X.indexOf(s.x);
  if (dir === "left") return { ...s, x: LOG_X[Math.max(0, i - 1)]! };
  if (dir === "right") return { ...s, x: LOG_X[Math.min(LOG_X.length - 1, i + 1)]! };
  return { ...s, y: dir === "up" ? "high" : "low" };
}
