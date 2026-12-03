/**
 * Where the round Log button stands: one of six spots — left, centre or right, low (over the tab bar)
 * or raised (a thumb's reach higher). A free position would be one more thing to fall off the screen
 * or land half over a row; six aligned ones always line up with the screen's edges and each other,
 * and dragging the button anywhere snaps it to the nearest (2026-12-03).
 *
 * Stored in meta `log_spot` as "right-low" and the like; anything else reads as the default.
 */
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

/**
 * The room the button moves in, in points from the top-left of the area it is drawn over: `width` and
 * `bottom` (the lowest its top-left may go, already clear of the tab bar) and `lift` (how much higher
 * a raised spot is), `edge` the inset from either side, `size` the button with its extrusion.
 */
export type LogRoom = { width: number; bottom: number; lift: number; edge: number; size: number };

/** The top-left corner of a spot. Never outside the room, however narrow it is. */
export function logSpotPoint(s: LogSpot, r: LogRoom): { x: number; y: number } {
  "worklet";
  const maxX = Math.max(r.edge, r.width - r.edge - r.size);
  const x = s.x === "left" ? r.edge : s.x === "right" ? maxX : Math.max(r.edge, (r.width - r.size) / 2);
  const y = Math.max(0, s.y === "low" ? r.bottom : r.bottom - r.lift);
  return { x, y };
}

/** Keeps a dragged corner inside the room: the button never leaves the screen, even mid-drag. */
export function clampLogPoint(p: { x: number; y: number }, r: LogRoom): { x: number; y: number } {
  "worklet";
  const maxX = Math.max(r.edge, r.width - r.edge - r.size);
  const top = Math.max(0, r.bottom - r.lift);
  return { x: Math.min(maxX, Math.max(r.edge, p.x)), y: Math.min(r.bottom, Math.max(top, p.y)) };
}

/** The spot nearest to where the button was let go. */
export function nearestLogSpot(p: { x: number; y: number }, r: LogRoom): LogSpot {
  let best = DEFAULT_LOG_SPOT, d = Infinity;
  for (const x of LOG_X) for (const y of LOG_Y) {
    const q = logSpotPoint({ x, y }, r);
    const dd = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (dd < d) { d = dd; best = { x, y }; }
  }
  return best;
}

/** One step for VoiceOver's actions (a drag is never the only way, DESIGN.md rule 6). */
export function stepLogSpot(s: LogSpot, dir: "left" | "right" | "up" | "down"): LogSpot {
  const i = LOG_X.indexOf(s.x);
  if (dir === "left") return { ...s, x: LOG_X[Math.max(0, i - 1)]! };
  if (dir === "right") return { ...s, x: LOG_X[Math.min(LOG_X.length - 1, i + 1)]! };
  return { ...s, y: dir === "up" ? "high" : "low" };
}
