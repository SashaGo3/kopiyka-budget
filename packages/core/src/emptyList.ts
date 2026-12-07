import type { SqlDriver } from "./db";

export type EmptyListAction =
  | { kind: "reset" }
  | { kind: "current" }
  | { kind: "earlier"; day: string }
  | { kind: "none" };

export function emptyListAction(s: {
  filters: number;
  scoped: boolean;
  isCurrent: boolean;
  earlierDay: string | null;
}): EmptyListAction {
  if (s.filters > 0 || s.scoped) return { kind: "reset" };
  if (!s.isCurrent) return { kind: "current" };
  if (s.earlierDay) return { kind: "earlier", day: s.earlierDay };
  return { kind: "none" };
}

export function latestDayBefore(db: SqlDriver, before: string, accountIds: readonly string[] = []): string | null {
  const scoped = accountIds.length ? ` AND account_id IN (${accountIds.map(() => "?").join(",")})` : "";
  const row = db.get<{ d: string | null }>(
    `SELECT MAX(substr(date, 1, 10)) AS d FROM transactions WHERE deleted=0 AND substr(date, 1, 10) < ?${scoped}`,
    [before, ...accountIds]);
  return row?.d ?? null;
}
