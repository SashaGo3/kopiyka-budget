import type { SqlDriver } from "./db";
import { addPeriod, budgetPeriod } from "./recurring";
import { categorySpend, inBudgetScope, listRows, tagSpend } from "./repo";
import { todayLocalDay, tripTagIds } from "./trips";

export interface SuggestedBudget {
  average_minor: number;
  periods: number;
  last_minor: number;
  year_minor: number | null;
  year_periods: number;
  all_minor: number;
  all_periods: number;
  max_minor: number;
  min_minor: number;
}

const MAX_PERIODS = 60;

export function suggestBudget(db: SqlDriver, o: { categoryIds: string[]; tagId: string | null; currency: string; accountIds?: string[]; startDay: number; today?: string; periods?: number }): SuggestedBudget | null {
  const n = o.periods ?? 3;
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const inScope = (cid: string | null) => inBudgetScope(o.categoryIds, cats, cid);
  const firstDay = db.get<{ d: string | null }>(`SELECT MIN(date) AS d FROM transactions WHERE deleted=0`)?.d?.slice(0, 10) ?? null;
  let end = budgetPeriod(o.today ?? todayLocalDay(), o.startDay).start;
  const perPeriod: number[] = [];
  const trips = tripTagIds(db);
  while (perPeriod.length < MAX_PERIODS) {
    const { start } = budgetPeriod(addPeriod(end, "daily", -1), o.startDay);
    const pool = o.tagId ? tagSpend(db, o.tagId, { fromIso: start, toIso: end, accountIds: o.accountIds, exceptTags: trips }) : categorySpend(db, start, end, o.accountIds, { exceptTags: trips });
    const scoped = pool.filter((s) => s.currency === o.currency && inScope(s.category_id));
    perPeriod.push(-scoped.reduce((a, s) => a + s.spent_minor, 0));
    end = start;
    if (perPeriod.length >= n && (!firstDay || start <= firstDay)) break;
  }
  if (!perPeriod.some((v) => v > 0)) return null;
  let oldest = 0;
  for (let i = 0; i < perPeriod.length; i++) if (perPeriod[i]! > 0) oldest = i;
  const history = perPeriod.slice(0, oldest + 1);
  const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  const year = history.length > n ? history.slice(0, 12) : null;
  return {
    average_minor: mean(perPeriod.slice(0, n)),
    periods: n,
    last_minor: perPeriod[0]!,
    year_minor: year ? mean(year) : null,
    year_periods: year ? year.length : 0,
    all_minor: mean(history),
    all_periods: history.length,
    max_minor: Math.max(...history),
    min_minor: Math.min(...history.filter((v) => v > 0)),
  };
}
