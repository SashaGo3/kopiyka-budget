export function slideDirection(fromStart: string, toStart: string): 1 | -1 | 0 {
  return toStart > fromStart ? 1 : toStart < fromStart ? -1 : 0;
}

export const ENTER_WINDOW_MS = 450;
export const ENTER_MS = 220;

export function listKey(sortGen: number, periodStart: string | null): string {
  return `sort-${sortGen}-${periodStart ?? "all"}`;
}
