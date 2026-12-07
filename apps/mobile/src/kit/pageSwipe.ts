export function pageAfterSwipe(page: number, count: number, dx: number, vx: number, width: number): number {
  "worklet";
  if (!width) return page;
  const flick = Math.abs(vx) > 500 ? -Math.sign(vx) : 0;
  const moved = Math.abs(dx) > width / 3 ? -Math.sign(dx) : 0;
  const step = flick || moved;
  return Math.max(0, Math.min(count - 1, page + step));
}
