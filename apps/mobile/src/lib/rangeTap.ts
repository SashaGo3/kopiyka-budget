export function rangeTap(start: string, end: string | null, d: string, maxStart?: string): [string, string | null] {
  if (end === null) return d >= start ? [start, d] : [d, start];
  if (maxStart && d > maxStart) return [start, d < start ? start : d];
  return [d, null];
}

export function daysTap(start: string, end: string | null, d: string, maxDay?: string): [string, string] {
  if (end === start && d !== start) {
    const [a, b] = d < start ? [d, start] : [start, d];
    if (!maxDay || b <= maxDay) return [a, b];
  }
  return [d, d];
}
