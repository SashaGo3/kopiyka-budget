import type { SqlDriver } from "./db";
import type { Category } from "./models";
import { jsonIds, listRows } from "./repo";
import { addPeriod, budgetPeriod } from "./recurring";
import { NO_PERSON } from "./people";

export type BlockMeasure = "spent" | "earned" | "count" | "average";
export type BlockTime = "period" | "week" | "months" | "weeks" | "weekdays" | "year";
export type BlockView = "number" | "bars" | "split" | "streak";

export interface BlockScope {
  categories?: string[];
  tags?: string[];
  accounts?: string[];
  under_minor?: number;
}

export interface BlockSpec {
  measure: BlockMeasure;
  scope: BlockScope;
  time: BlockTime;
  view: BlockView;
  limit?: number;
  currency?: string;
}

export const DEFAULT_BLOCK: BlockSpec = { measure: "spent", scope: {}, time: "months", view: "bars" };

export interface BlockRow { day: string; amount_minor: number; category_id: string | null; tag_ids: string[]; account_id: string; currency: string; payee: string | null }

export interface BlockBar { key: string; value: number; now?: boolean }
export interface BlockSlice { id: string | null; value: number }
export interface BlockResult {
  currency: string;
  value: number;
  usual: number | null;
  projected: number | null;
  bars: BlockBar[];
  split: BlockSlice[];
  streak: { days: number; best: number } | null;
  over: boolean;
  heading: boolean;
  rows: number;
}

export function blockRows(db: SqlDriver, today: string): BlockRow[] {
  const from = addPeriod(today, "daily", -400);
  return db.all<{ date: string; amount_minor: number; category_id: string | null; tag_ids: string | null; account_id: string; currency: string; payee: string | null }>(
    `SELECT t.date, t.amount_minor, t.category_id, t.tag_ids, t.account_id, a.currency, t.payee
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.transfer_id IS NULL AND ${NO_PERSON} AND t.date>=?`,
    [from],
  ).map((r) => ({ day: r.date.slice(0, 10), amount_minor: r.amount_minor, category_id: r.category_id, tag_ids: jsonIds(r.tag_ids), account_id: r.account_id, currency: r.currency, payee: r.payee }));
}

export function expandCategories(ids: string[], cats: Pick<Category, "id" | "parent_id">[]): Set<string> {
  const out = new Set(ids);
  for (const c of cats) if (c.parent_id && out.has(c.parent_id)) out.add(c.id);
  return out;
}

function matcher(spec: BlockSpec, cats: Pick<Category, "id" | "parent_id">[]): (r: BlockRow) => boolean {
  const s = spec.scope;
  const catSet = s.categories?.length ? expandCategories(s.categories, cats) : null;
  const tagSet = s.tags?.length ? new Set(s.tags) : null;
  const accSet = s.accounts?.length ? new Set(s.accounts) : null;
  const income = spec.measure === "earned";
  return (r) => {
    if (income ? r.amount_minor <= 0 : r.amount_minor >= 0) return false;
    if (catSet && !(r.category_id && catSet.has(r.category_id))) return false;
    if (tagSet && !r.tag_ids.some((t) => tagSet.has(t))) return false;
    if (accSet && !accSet.has(r.account_id)) return false;
    if (s.under_minor != null && Math.abs(r.amount_minor) > s.under_minor) return false;
    return true;
  };
}

function dayDiff(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number) as [number, number, number];
  const [yb, mb, db] = b.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addPeriod(day, "daily", -dow);
}
export function weekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

function measure(rows: BlockRow[], m: BlockMeasure): number {
  if (m === "count") return rows.length;
  const sum = rows.reduce((n, r) => n + Math.abs(r.amount_minor), 0);
  return m === "average" ? (rows.length ? Math.round(sum / rows.length) : 0) : sum;
}

const inWin = (r: BlockRow, w: { start: string; end: string }) => r.day >= w.start && r.day < w.end;

function periodsBack(today: string, startDay: number, n: number): { start: string; end: string }[] {
  const out = [budgetPeriod(today, startDay)];
  while (out.length < n) out.unshift(budgetPeriod(addPeriod(out[0]!.start, "daily", -1), startDay));
  return out;
}
function weeksBack(today: string, n: number): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  let s = weekStart(today);
  for (let i = 0; i < n; i++) { out.unshift({ start: s, end: addPeriod(s, "daily", 7) }); s = addPeriod(s, "daily", -7); }
  return out;
}

export function computeBlock(all: BlockRow[], spec: BlockSpec, o: { today: string; startDay: number; cats: Pick<Category, "id" | "parent_id">[] }): BlockResult {
  const match = matcher(spec, o.cats);
  const matched = all.filter(match);
  const currency = spec.currency ?? topCurrency(matched) ?? topCurrency(all) ?? "";
  const rows = matched.filter((r) => r.currency === currency && r.day <= o.today);
  const m = spec.measure;
  const tomorrow = addPeriod(o.today, "daily", 1);

  let now: { start: string; end: string };
  let before: { start: string; end: string }[] = [];
  let bars: BlockBar[] = [];
  const weekly = spec.time === "week" || spec.time === "weeks";
  if (spec.time === "weekdays" || spec.time === "year") {
    const span = periodsBack(o.today, o.startDay, spec.time === "year" ? 12 : 3);
    now = { start: span[0]!.start, end: tomorrow };
    const inSpan = rows.filter((r) => inWin(r, now));
    bars = spec.time === "year"
      ? span.map((p) => ({ key: p.start, value: measure(inSpan.filter((r) => inWin(r, p)), m), now: o.today >= p.start && o.today < p.end }))
      : [0, 1, 2, 3, 4, 5, 6].map((d) => ({ key: String(d), value: measure(inSpan.filter((r) => weekday(r.day) === d), m), now: weekday(o.today) === d }));
  } else {
    const wins = weekly ? weeksBack(o.today, spec.time === "weeks" ? 8 : 5) : periodsBack(o.today, o.startDay, spec.time === "months" ? 6 : 4);
    const cur = wins[wins.length - 1]!;
    const elapsed = Math.max(1, Math.min(dayDiff(cur.start, cur.end), dayDiff(cur.start, o.today) + 1));
    now = { start: cur.start, end: tomorrow < cur.end ? tomorrow : cur.end };
    before = wins.slice(0, -1).slice(-3).map((w) => ({ start: w.start, end: addPeriod(w.start, "daily", elapsed) < w.end ? addPeriod(w.start, "daily", elapsed) : w.end }));
    if (spec.time === "months" || spec.time === "weeks") {
      bars = wins.map((w) => ({ key: w.start, value: measure(rows.filter((r) => inWin(r, w)), m), now: w === cur }));
    } else {
      const len = dayDiff(cur.start, cur.end);
      bars = Array.from({ length: len }, (_, i) => {
        const day = addPeriod(cur.start, "daily", i);
        return { key: day, value: measure(rows.filter((r) => r.day === day), m), now: day === o.today };
      });
    }
  }
  const nowRows = rows.filter((r) => inWin(r, now));
  const value = measure(nowRows, m);
  const usual = before.length && rows.some((r) => r.day < now.start) ? Math.round(before.reduce((n, w) => n + measure(rows.filter((r) => inWin(r, w)), m), 0) / before.length) : null;

  let projected: number | null = null;
  if (before.length && m !== "average") {
    const cur = weekly ? weeksBack(o.today, 1)[0]! : budgetPeriod(o.today, o.startDay);
    const len = dayDiff(cur.start, cur.end), done = dayDiff(cur.start, o.today) + 1;
    if (done < len && done >= Math.min(7, len / 3)) projected = Math.round((value / done) * len);
  }

  const byTag = !!spec.scope.categories?.length && !spec.scope.tags?.length;
  const slices = new Map<string | null, BlockRow[]>();
  for (const r of nowRows) {
    const keys: (string | null)[] = byTag ? (r.tag_ids.length ? r.tag_ids : [null]) : [topCategory(r.category_id, o.cats)];
    for (const k of keys) slices.set(k, [...(slices.get(k) ?? []), r]);
  }
  const split = [...slices].map(([id, rs]) => ({ id, value: measure(rs, m) })).sort((a, b) => b.value - a.value);

  const streak = streakOf(rows, o.today);
  const limit = spec.limit ?? null;
  return {
    currency, value, usual, projected, bars, split, streak,
    over: limit != null && value > limit,
    heading: limit != null && value <= limit && projected != null && projected > limit,
    rows: rows.length,
  };
}

function topCategory(id: string | null, cats: Pick<Category, "id" | "parent_id">[]): string | null {
  if (!id) return null;
  const c = cats.find((x) => x.id === id);
  return c?.parent_id && cats.some((x) => x.id === c.parent_id) ? c.parent_id : id;
}

function topCurrency(rows: BlockRow[]): string | null {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.currency, (n.get(r.currency) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function streakOf(rows: BlockRow[], today: string): { days: number; best: number } | null {
  if (!rows.length) return null;
  const days = [...new Set(rows.map((r) => r.day))].filter((d) => d <= today && d >= addPeriod(today, "daily", -365)).sort();
  if (!days.length) return null;
  const current = dayDiff(days[days.length - 1]!, today);
  let best = current;
  for (let i = 1; i < days.length; i++) best = Math.max(best, dayDiff(days[i - 1]!, days[i]!) - 1);
  return { days: current, best };
}

export type BlockHintKind = "rising" | "small" | "weekday" | "habit" | "top";
export interface BlockHint { kind: BlockHintKind; spec: BlockSpec; about: string | null; n: number; m?: number }

export function suggestBlocks(all: BlockRow[], o: { today: string; startDay: number; cats: Pick<Category, "id" | "parent_id">[]; tagIds: string[] }): BlockHint[] {
  const out: BlockHint[] = [];
  const spend = all.filter((r) => r.amount_minor < 0 && r.day <= o.today);
  const currency = topCurrency(spend);
  if (!currency) return out;
  const rows = spend.filter((r) => r.currency === currency);
  const span = periodsBack(o.today, o.startDay, 6);
  const recent = span.slice(-2), earlier = span.slice(0, -2);
  const sum = (rs: BlockRow[]) => rs.reduce((n, r) => n - r.amount_minor, 0);

  const rising: BlockHint[] = [];
  for (const id of o.tagIds) {
    const rs = rows.filter((r) => r.tag_ids.includes(id));
    if (rs.length < 4) continue;
    const a = recent.reduce((n, w) => n + sum(rs.filter((r) => inWin(r, w))), 0) / recent.length;
    const b = earlier.reduce((n, w) => n + sum(rs.filter((r) => inWin(r, w))), 0) / earlier.length;
    if (b > 0 && a >= 1.8 * b && a >= 5000) rising.push({ kind: "rising", about: id, n: Math.round((a / b) * 10) / 10, spec: { measure: "spent", scope: { tags: [id] }, time: "months", view: "bars", currency } });
  }
  rising.sort((x, y) => y.n - x.n);
  out.push(...rising.slice(0, 2));

  const habit = o.tagIds.map((id) => ({ id, rs: rows.filter((r) => r.tag_ids.includes(id) && r.day >= span[0]!.start) }))
    .filter((h) => h.rs.length >= 5 && sum(h.rs) / h.rs.length <= 6000)
    .sort((a, b) => b.rs.length - a.rs.length)[0];
  if (habit) out.push({ kind: "habit", about: habit.id, n: habit.rs.length, spec: { measure: "spent", scope: { tags: [habit.id] }, time: "months", view: "streak", currency } });

  const under = currency === "PLN" || currency === "UAH" ? 3000 : 1000;
  const small = rows.filter((r) => -r.amount_minor <= under && r.day >= span[0]!.start);
  if (small.length >= 10) out.push({ kind: "small", about: null, n: small.length, m: sum(small), spec: { measure: "spent", scope: { under_minor: under }, time: "months", view: "bars", currency } });

  const last3 = rows.filter((r) => r.day >= span[3]!.start);
  const total = sum(last3);
  if (total > 0) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((d) => sum(last3.filter((r) => weekday(r.day) === d)));
    const top = days.indexOf(Math.max(...days));
    const share = Math.round((days[top]! / total) * 100);
    if (share >= 20) out.push({ kind: "weekday", about: null, n: top, m: share, spec: { measure: "spent", scope: {}, time: "weekdays", view: "bars", currency } });
  }

  if (rows.some((r) => inWin(r, span[span.length - 1]!))) out.push({ kind: "top", about: null, n: 0, spec: { measure: "spent", scope: {}, time: "period", view: "split", currency } });
  return out;
}

export function blockOf(raw: unknown): BlockSpec {
  const b = (raw && typeof raw === "object" ? raw : {}) as Partial<BlockSpec>;
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
  const s = (b.scope && typeof b.scope === "object" ? b.scope : {}) as BlockScope;
  return {
    measure: pick(b.measure, ["spent", "earned", "count", "average"] as const, "spent"),
    time: pick(b.time, ["period", "week", "months", "weeks", "weekdays", "year"] as const, "months"),
    view: pick(b.view, ["number", "bars", "split", "streak"] as const, "bars"),
    scope: { categories: ids(s.categories), tags: ids(s.tags), accounts: ids(s.accounts), under_minor: typeof s.under_minor === "number" && s.under_minor > 0 ? s.under_minor : undefined },
    limit: typeof b.limit === "number" && b.limit > 0 ? b.limit : undefined,
    currency: typeof b.currency === "string" && b.currency ? b.currency : undefined,
  };
}

export function blockFor(db: SqlDriver, spec: BlockSpec, o: { today: string; startDay: number }): BlockResult {
  const cats = listRows(db, "categories", "deleted=0") as Category[];
  return computeBlock(blockRows(db, o.today), spec, { ...o, cats });
}
