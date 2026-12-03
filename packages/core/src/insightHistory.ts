import type { SqlDriver } from "./db";
import type { InsightParams } from "./insights";
import { categorySpend, getRow, inBudgetScope, listRows } from "./repo";
import { addPeriod, budgetPeriod } from "./recurring";
import { tripTagIds } from "./trips";

export interface SeriesPoint {
  start: string;
  end: string;
  minor: number;
  current: boolean;
}

export interface Series {
  currency: string;
  points: SeriesPoint[];
  average_minor: number;
  periods: number;
  last_minor: number;
  max_minor: number;
  min_minor: number;
  current_minor: number | null;
}

export function toSeries(currency: string, points: SeriesPoint[], o: { skipEmpty?: boolean } = {}): Series | null {
  const first = points.findIndex((p) => p.minor !== 0);
  if (first < 0) return null;
  const kept = points.slice(first);
  const done = kept.filter((p) => !p.current && (!o.skipEmpty || p.minor !== 0));
  const values = done.map((p) => p.minor);
  const nonzero = values.filter((v) => v !== 0);
  const current = kept.find((p) => p.current);
  return {
    currency, points: kept,
    average_minor: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0,
    periods: values.length,
    last_minor: values[values.length - 1] ?? 0,
    max_minor: values.length ? Math.max(...values) : 0,
    min_minor: nonzero.length ? Math.min(...nonzero) : 0,
    current_minor: current ? current.minor : null,
  };
}

export function periodWindows(today: string, startDay: number, count: number): { start: string; end: string; current: boolean }[] {
  const out: { start: string; end: string; current: boolean }[] = [];
  let { start, end } = budgetPeriod(today, startDay);
  for (let i = 0; i < count; i++) {
    out.unshift({ start, end, current: i === 0 });
    end = start;
    start = budgetPeriod(addPeriod(start, "daily", -1), startDay).start;
  }
  return out;
}

export function regularWindows(p: InsightParams, today: string): { start: string; end: string }[] {
  const freq = p.frequency ?? "monthly";
  const months = p.window_months && p.window_months > 0 ? p.window_months : null;
  const n = freq === "weekly" ? (months ? Math.round((months * 52) / 12) : 12) : months ?? 6;
  let end = freq === "weekly" ? addPeriod(today, "daily", 1) : budgetPeriod(today, 1).end;
  const out: { start: string; end: string }[] = [];
  for (let i = 0; i < n; i++) {
    const start = freq === "weekly" ? addPeriod(end, "daily", -7) : addPeriod(end, "monthly", -1);
    out.push({ start, end });
    end = start;
  }
  return out;
}

export function regularSeries(db: SqlDriver, p: InsightParams, o: { today: string; accountIds?: string[] }): Series[] {
  const ids = p.category_ids ?? [];
  if (!ids.length) return [];
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const scope = new Set(ids);
  const inScope = (cid: string | null) => !!cid && (scope.has(cid) || scope.has(cats.get(cid)?.parent_id ?? ""));
  const windows = regularWindows(p, o.today).reverse();
  const per = new Map<string, number[]>();
  windows.forEach((w, i) => {
    for (const s of categorySpend(db, w.start, w.end, o.accountIds)) {
      if (!inScope(s.category_id)) continue;
      const arr = per.get(s.currency) ?? new Array<number>(windows.length).fill(0);
      arr[i]! += -s.spent_minor; per.set(s.currency, arr);
    }
  });
  const running = (p.frequency ?? "monthly") === "monthly";
  return [...per].flatMap(([currency, arr]) => {
    const points = windows.map((w, i) => ({ start: w.start, end: w.end, minor: arr[i]!, current: running && i === windows.length - 1 }));
    const values = points.map((x) => x.minor), nonzero = values.filter((v) => v > 0);
    const done = running ? values.slice(0, -1) : values;
    return [{ currency, points, average_minor: Math.round(values.reduce((a, b) => a + b, 0) / values.length), periods: values.length,
      last_minor: done[done.length - 1] ?? 0, max_minor: Math.max(...values), min_minor: nonzero.length ? Math.min(...nonzero) : 0,
      current_minor: running ? values[values.length - 1]! : null }];
  });
}

export function spendSeries(db: SqlDriver, o: { categoryIds: string[]; accountIds?: string[]; startDay: number; today: string; count?: number }): Series[] {
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const trips = tripTagIds(db);
  const windows = periodWindows(o.today, o.startDay, o.count ?? 12);
  const per = new Map<string, number[]>();
  windows.forEach((w, i) => {
    for (const s of categorySpend(db, w.start, w.end, o.accountIds, { exceptTags: trips })) {
      if (!inBudgetScope(o.categoryIds, cats, s.category_id)) continue;
      const arr = per.get(s.currency) ?? new Array<number>(windows.length).fill(0);
      arr[i]! += -s.spent_minor; per.set(s.currency, arr);
    }
  });
  return [...per].flatMap(([currency, arr]) => toSeries(currency, windows.map((w, i) => ({ ...w, minor: arr[i]! }))) ?? []);
}

export interface IncomeSource { category_id: string | null; payee: string | null; currency: string; minor: number; n: number }

export function incomeSeries(db: SqlDriver, o: { accountIds?: string[]; startDay: number; today: string; count?: number }): Series[] {
  const windows = periodWindows(o.today, o.startDay, o.count ?? 12);
  const scope = o.accountIds?.length ? ` AND t.account_id IN (${o.accountIds.map(() => "?").join(",")})` : "";
  const per = new Map<string, number[]>();
  windows.forEach((w, i) => {
    const rows = db.all<{ currency: string; minor: number }>(
      `SELECT a.currency AS currency, SUM(t.amount_minor) AS minor FROM transactions t JOIN accounts a ON a.id=t.account_id
       WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND t.debt_id IS NULL AND t.amount_minor>0 AND t.date>=? AND t.date<?${scope}
       GROUP BY a.currency`, [w.start, w.end, ...(o.accountIds?.length ? o.accountIds : [])]);
    for (const r of rows) {
      const arr = per.get(r.currency) ?? new Array<number>(windows.length).fill(0);
      arr[i]! += r.minor; per.set(r.currency, arr);
    }
  });
  return [...per].flatMap(([currency, arr]) => toSeries(currency, windows.map((w, i) => ({ ...w, minor: arr[i]! })), { skipEmpty: true }) ?? [])
    .sort((a, b) => b.periods - a.periods || b.average_minor - a.average_minor);
}

export function incomeSources(db: SqlDriver, o: { start: string; end: string; accountIds?: string[] }): IncomeSource[] {
  const scope = o.accountIds?.length ? ` AND t.account_id IN (${o.accountIds.map(() => "?").join(",")})` : "";
  return db.all<{ category_id: string | null; payee: string | null; currency: string; minor: number; n: number }>(
    `SELECT t.category_id AS category_id, t.payee AS payee, a.currency AS currency, SUM(t.amount_minor) AS minor, COUNT(*) AS n
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND t.debt_id IS NULL AND t.amount_minor>0 AND t.date>=? AND t.date<?${scope}
     GROUP BY t.category_id, t.payee, a.currency ORDER BY minor DESC`, [o.start, o.end, ...(o.accountIds?.length ? o.accountIds : [])]);
}

export interface AccountPeriod { start: string; end: string; current: boolean; in_minor: number; out_minor: number; net_minor: number; balance_minor: number }

export function accountHistory(db: SqlDriver, accountId: string, o: { startDay: number; today: string; count?: number }): { currency: string; periods: AccountPeriod[] } | null {
  const a = getRow(db, "accounts", accountId);
  if (!a) return null;
  const windows = periodWindows(o.today, o.startDay, o.count ?? 12);
  const first = db.get<{ d: string | null }>(`SELECT MIN(date) AS d FROM transactions WHERE deleted=0 AND account_id=?`, [accountId])?.d ?? null;
  const periods = windows.filter((w) => !first || w.end > first).map((w) => {
    const r = db.get<{ inn: number | null; out: number | null; bal: number | null }>(
      `SELECT SUM(CASE WHEN date>=? AND amount_minor>0 THEN amount_minor ELSE 0 END) AS inn,
              SUM(CASE WHEN date>=? AND amount_minor<0 THEN amount_minor ELSE 0 END) AS out,
              SUM(amount_minor) AS bal
       FROM transactions WHERE deleted=0 AND account_id=? AND date<?`, [w.start, w.start, accountId, w.end]);
    const inn = r?.inn ?? 0, out = -(r?.out ?? 0);
    return { ...w, in_minor: inn, out_minor: out, net_minor: inn - out, balance_minor: r?.bal ?? 0 };
  });
  return { currency: a.currency, periods };
}
