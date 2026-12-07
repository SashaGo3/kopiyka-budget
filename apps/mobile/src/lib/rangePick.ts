export function rangePick(order: string[], base: Set<string>, anchor: string, current: string, target: boolean): Set<string> {
  const a = order.indexOf(anchor), i = order.indexOf(current);
  if (a < 0 || i < 0) return base;
  const next = new Set(base);
  for (let k = Math.min(a, i); k <= Math.max(a, i); k++) { if (target) next.add(order[k]!); else next.delete(order[k]!); }
  return next;
}
