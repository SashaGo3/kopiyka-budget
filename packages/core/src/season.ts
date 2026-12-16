import { SEASON_THEME } from "./themes";

export function inSeason(now: Date): boolean {
  const m = now.getMonth();
  return m === 11 || m === 0;
}

export function seasonKey(now: Date): string {
  return String(now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());
}

export function themeOffered(id: string, now: Date): boolean {
  return id !== SEASON_THEME || inSeason(now);
}

export type SeasonState = { theme: string | null; before: string | null; applied: string | null };
export type SeasonChange = { theme: string; before: string | null; applied?: string };

export function seasonStep(s: SeasonState, now: Date): SeasonChange | null {
  if (inSeason(now)) {
    const key = seasonKey(now);
    if (s.applied === key) return null;
    const before = s.theme && s.theme !== SEASON_THEME ? s.theme : "";
    return { theme: SEASON_THEME, before, applied: key };
  }
  if (s.theme !== SEASON_THEME) return null;
  return { theme: s.before ?? "", before: null };
}
