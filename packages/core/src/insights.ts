import type { SqlDriver } from "./db";
import type { Budget, Category, Frequency, Importance, InsightKind, RecurringRule, Transaction } from "./models";
import { normTitle } from "./detect";
import { accountBalanceMinor, budgetCategoryIds, categorySpend, getRow, inBudgetScope, jsonIds, listRows, recurringSpend, tagIdsOf, tagSpend } from "./repo";
import { addPeriod, budgetPeriod, dueOccurrences, occurrencesBetween } from "./recurring";
import { categoryImportance } from "./importance";
import { commitments } from "./commitments";
import { tripTagIds } from "./trips";
import { latestCachedRate } from "./rates";
import { convertMinor } from "./money";
import { shownPaymentIcon } from "./logos";
import { periodWindows, regularSeries, toSeries, type Series } from "./insightHistory";
import type { FutureInputs } from "./forecast";

export interface UpcomingTemplate { category_id: string | null; tag_ids: string[]; notes: string | null; amount_minor: number; account_id: string }

export interface InsightParams {
  title?: string;
  account_id?: string;
  account_ids?: string[];
  target_minor?: number;
  monthly_minor?: number;
  months?: number;
  extra_pct?: number;
  window_months?: number;
  category_ids?: string[];
  exclude_rule_ids?: string[];
  templates?: UpcomingTemplate[];
  frequency?: Extract<Frequency, "weekly" | "monthly">;
  category_tags?: Record<string, string[]>;
  include_recurring?: boolean;
  hide_done?: boolean;
  sum?: "left" | "total";
  ticked?: { period: string; keys: string[] };
  deadline?: string;
  block?: unknown;
  future?: FutureInputs;
}

export type OfferedInsightKind = Exclude<InsightKind, "recurring_spend" | "upcoming" | "safe_to_spend" | "custom">;
export const INSIGHT_KINDS: { kind: OfferedInsightKind; title: string; hint: string; instant?: boolean }[] = [
  { instant: true, kind: "free_money", title: "Left in budgets", hint: "What is left of your budgets this period, and what is still to be charged" },
  { instant: true, kind: "days_to_salary", title: "Until salary", hint: "Days left in the period and what you can spend per day" },
  { instant: true, kind: "forecast", title: "Siriusia sees the future", hint: "Work it out: savings, a goal, a habit, a loan" },
  { kind: "savings_goal", title: "Savings goal", hint: "Progress of an account towards a target, and when you get there" },
  { kind: "account_balance", title: "Account balance", hint: "What is left on one account, and what moved this period" },
  { kind: "checklist", title: "Payments checklist", hint: "Which of these categories still have no transaction this period" },
  { kind: "subscriptions", title: "Subscriptions per year", hint: "What your recurring expenses cost yearly" },
  { kind: "regular", title: "Regular spending", hint: "Weekly or monthly average for a category" },
  { instant: true, kind: "values", title: "What it went on", hint: "This period split by how much each category matters to you" },
  { kind: "safety_buffer", title: "Safety buffer", hint: "How many months you could live on your money" },
  { instant: true, kind: "month_vs_usual", title: "Month vs usual", hint: "What is above or below your usual spending this period" },
  { instant: true, kind: "one_offs", title: "Biggest one-offs", hint: "The largest purchases this period that were not recurring" },
  { instant: true, kind: "top_shops", title: "Where you shop most", hint: "The shops this period's money went to, and how that compares" },
  { instant: true, kind: "spending_map", title: "Spending map", hint: "Where this period's money was spent, on a map" },
];

export function retiredKind(kind: InsightKind): InsightKind | null {
  if (kind === "safe_to_spend") return "free_money";
  if (kind === "recurring_spend" || kind === "upcoming") return null;
  return kind;
}

export const HISTORY_PERIODS = 6;

export function recentPeriods(today: string, startDay: number, count = HISTORY_PERIODS): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  let { start, end } = budgetPeriod(today, startDay);
  for (let i = 0; i < count; i++) {
    out.unshift({ start, end });
    end = start;
    start = addPeriod(start, "monthly", -1);
  }
  return out;
}

export interface RecurringSpendLine { rule: RecurringRule; title: string; currency: string; spent_minor: number; n: number }
export interface RecurringSpendResult { lines: RecurringSpendLine[]; totals: { currency: string; minor: number }[]; posted: number; due: number }

export function recurringSpendInsight(db: SqlDriver, o: { start: string; end: string; accountIds?: string[]; today: string }): RecurringSpendResult {
  const rules = new Map((listRows(db, "recurring_rules", "1=1") as RecurringRule[]).map((r) => [r.id, r]));
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c.name]));
  const lines: RecurringSpendLine[] = [];
  const totals = new Map<string, number>();
  for (const row of recurringSpend(db, o.start, o.end, o.accountIds)) {
    const rule = rules.get(row.recurring_id);
    if (!rule) continue;
    const title = rule.payee || (rule.category_id ? cats.get(rule.category_id) : null) || "Recurring";
    lines.push({ rule, title, currency: row.currency, spent_minor: row.spent_minor, n: row.n });
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.spent_minor);
  }
  lines.sort((a, b) => a.spent_minor - b.spent_minor);
  const due = (listRows(db, "recurring_rules", "deleted=0 AND active=1 AND auto_post=0") as RecurringRule[])
    .filter((r) => dueOccurrences(r, o.today).length).length;
  return { lines, totals: [...totals].map(([currency, minor]) => ({ currency, minor })), posted: lines.reduce((a, l) => a + l.n, 0), due };
}

export function parseInsightParams(raw: string): InsightParams {
  try { const v = JSON.parse(raw); return v && typeof v === "object" ? (v as InsightParams) : {}; } catch { return {}; }
}

export function activeBudgets(db: SqlDriver, _end: string, budgetAccount: string | null): Budget[] {
  const rows = listRows(db, "budgets", "deleted=0 AND period='monthly'", [], "starts DESC, rowid DESC");
  const seen = new Set<string>();
  const out: Budget[] = [];
  for (const b of rows) {
    if ((b.account_id ?? null) !== budgetAccount) continue;
    const key = `${b.tag_id ? `tag:${b.tag_id}` : budgetCategoryIds(b).join("+") || "all"}|${b.currency}`;
    if (seen.has(key)) continue; seen.add(key); out.push(b);
  }
  return out.sort((a, z) => (a.sort ?? 0) - (z.sort ?? 0));
}

export interface BudgetRow { budget: Budget; spent_minor: number; children: { category_id: string | null; spent_minor: number }[] }

export function budgetRows(db: SqlDriver, o: { start: string; end: string; accountIds?: string[]; budgetAccount: string | null }): BudgetRow[] {
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const trips = tripTagIds(db);
  const spend = categorySpend(db, o.start, o.end, o.accountIds, { exceptTags: trips });
  return activeBudgets(db, o.end, o.budgetAccount).map((b) => budgetRowIn(db, b, o, cats, trips, spend));
}

export function budgetRow(db: SqlDriver, b: Budget, o: { start: string; end: string; accountIds?: string[] }): BudgetRow {
  const trips = tripTagIds(db);
  return budgetRowIn(db, b, o, new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c])), trips, b.tag_id ? [] : categorySpend(db, o.start, o.end, o.accountIds, { exceptTags: trips }));
}

function budgetRowIn(db: SqlDriver, b: Budget, o: { start: string; end: string; accountIds?: string[] }, cats: Map<string, Category>, trips: string[], spend: ReturnType<typeof categorySpend>): BudgetRow {
  const ids = budgetCategoryIds(b);
  const pool = b.tag_id ? tagSpend(db, b.tag_id, { fromIso: o.start, toIso: o.end, accountIds: o.accountIds, exceptTags: trips }) : spend;
  const scoped = pool.filter((s) => s.currency === b.currency && inBudgetScope(ids, cats, s.category_id));
  return { budget: b, spent_minor: -scoped.reduce((a, s) => a + s.spent_minor, 0), children: scoped.map((s) => ({ category_id: s.category_id, spent_minor: -s.spent_minor })) };
}

export function budgetSeries(db: SqlDriver, b: Budget, o: { accountIds?: string[]; startDay: number; today: string; count?: number }): Series | null {
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const trips = tripTagIds(db);
  const windows = periodWindows(o.today, o.startDay, o.count ?? 12);
  return toSeries(b.currency, windows.map((w) => ({ ...w, minor: budgetRowIn(db, b, { ...w, accountIds: o.accountIds }, cats, trips, b.tag_id ? [] : categorySpend(db, w.start, w.end, o.accountIds, { exceptTags: trips })).spent_minor })));
}

export interface MoneyByCurrency { currency: string; minor: number }

export function freeMoney(db: SqlDriver, o: { start: string; end: string; accountIds?: string[]; budgetAccount: string | null }): MoneyByCurrency[] {
  const rows = budgetRows(db, o).filter((r) => r.budget.in_planned !== 0);
  const out = new Map<string, number>();
  const overall = new Set(rows.filter((r) => !budgetCategoryIds(r.budget).length).map((r) => r.budget.currency));
  for (const r of rows) {
    if (budgetCategoryIds(r.budget).length && overall.has(r.budget.currency)) continue;
    out.set(r.budget.currency, (out.get(r.budget.currency) ?? 0) + r.budget.amount_minor - r.spent_minor);
  }
  return [...out].map(([currency, minor]) => ({ currency, minor }));
}

export function daysUntil(today: string, day: string): number {
  return Math.round((Date.parse(day + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000);
}

export function daysToSalary(db: SqlDriver, o: { today: string; startDay: number; accountIds?: string[]; budgetAccount: string | null }): { days: number; next: string; per_day: MoneyByCurrency[] } {
  const { start, end } = budgetPeriod(o.today, o.startDay);
  const days = Math.max(1, daysUntil(o.today, end));
  const free = freeMoney(db, { start, end, accountIds: o.accountIds, budgetAccount: o.budgetAccount });
  return { days, next: end, per_day: free.map((f) => ({ currency: f.currency, minor: Math.round(f.minor / days) })) };
}

export interface AccountLeftover {
  name: string; currency: string;
  balance_minor: number;
  with_pending_minor: number;
  in_minor: number;
  out_minor: number;
}

export function accountLeftover(db: SqlDriver, p: InsightParams, o: { start: string; end: string }): AccountLeftover | null {
  const a = p.account_id ? getRow(db, "accounts", p.account_id) : undefined;
  if (!a) return null;
  const moved = db.get<{ inn: number | null; out: number | null }>(
    `SELECT SUM(CASE WHEN amount_minor>0 THEN amount_minor ELSE 0 END) AS inn,
            SUM(CASE WHEN amount_minor<0 THEN amount_minor ELSE 0 END) AS out
     FROM transactions WHERE deleted=0 AND account_id=? AND date>=? AND date<?`, [a.id, o.start, o.end]);
  return {
    name: a.name, currency: a.currency,
    balance_minor: accountBalanceMinor(db, a.id),
    with_pending_minor: accountBalanceMinor(db, a.id, { includePending: true }),
    in_minor: moved?.inn ?? 0, out_minor: -(moved?.out ?? 0),
  };
}

export function savingsGoal(db: SqlDriver, p: InsightParams): { balance: number; target: number; currency: string; ratio: number } | null {
  const a = p.account_id ? getRow(db, "accounts", p.account_id) : undefined;
  if (!a) return null;
  const balance = accountBalanceMinor(db, a.id, { includePending: true });
  const target = p.target_minor ?? 0;
  return { balance, target, currency: a.currency, ratio: target > 0 ? Math.max(0, Math.min(1, balance / target)) : 0 };
}

export interface ValuePeriod {
  start: string;
  by_level: Record<Importance, number>;
  total_minor: number;
  essential_share: number | null;
}

export interface ValueSplit {
  currency: string;
  periods: ValuePeriod[];
  now: ValuePeriod;
  unmarked_minor: number;
  categories: Record<Importance, { category_id: string | null; minor: number }[]>;
}

export function valueSplit(db: SqlDriver, o: { today: string; startDay: number; accountIds?: string[]; periods?: number }): ValueSplit[] {
  const cats = listRows(db, "categories", "1=1") as Category[];
  const level = categoryImportance(cats);
  const windows = recentPeriods(o.today, o.startDay, o.periods ?? HISTORY_PERIODS);
  const byCurrency = new Map<string, ValuePeriod[]>();
  const nowCats = new Map<string, Record<Importance, { category_id: string | null; minor: number }[]>>();
  const last = windows[windows.length - 1];
  for (const w of windows) {
    const here = new Map<string, Record<Importance, number>>();
    for (const s of categorySpend(db, w.start, w.end, o.accountIds)) {
      const at = (s.category_id ? level.get(s.category_id) : 0) ?? 0;
      const row = here.get(s.currency) ?? { 0: 0, 1: 0, 2: 0, 3: 0 };
      row[at] += -s.spent_minor;
      here.set(s.currency, row);
      if (w === last) {
        const lists = nowCats.get(s.currency) ?? { 0: [], 1: [], 2: [], 3: [] };
        lists[at].push({ category_id: s.category_id, minor: -s.spent_minor });
        nowCats.set(s.currency, lists);
      }
    }
    for (const c of new Set([...here.keys(), ...byCurrency.keys()])) {
      const by_level = here.get(c) ?? { 0: 0, 1: 0, 2: 0, 3: 0 };
      const total_minor = by_level[0] + by_level[1] + by_level[2] + by_level[3];
      const list = byCurrency.get(c) ?? [];
      while (list.length < windows.indexOf(w)) list.push({ start: windows[list.length]!.start, by_level: { 0: 0, 1: 0, 2: 0, 3: 0 }, total_minor: 0, essential_share: null });
      list.push({ start: w.start, by_level, total_minor, essential_share: total_minor > 0 ? by_level[3] / total_minor : null });
      byCurrency.set(c, list);
    }
  }
  return [...byCurrency]
    .map(([currency, periods]) => {
      const lists = nowCats.get(currency) ?? { 0: [], 1: [], 2: [], 3: [] };
      for (const lv of [0, 1, 2, 3] as const) lists[lv].sort((a, b) => b.minor - a.minor);
      return { currency, periods, now: periods[periods.length - 1]!, unmarked_minor: periods[periods.length - 1]!.by_level[0], categories: lists };
    })
    .filter((v) => v.periods.some((p) => p.total_minor > 0))
    .sort((a, b) => b.now.total_minor - a.now.total_minor);
}

export interface SafetyBuffer {
  currency: string;
  essential_minor: number;
  base_minor: number;
  extra_pct: number;
  have_minor: number;
  months_covered: number | null;
  months_wanted: number;
  target_minor: number;
  ratio: number;
  periods: number;
  account_ids: string[];
  basis: "chosen" | "important";
  missing: string[];
  no_essentials: boolean;
}

export function safetyBuffer(db: SqlDriver, p: InsightParams, o: { today: string; startDay: number }): SafetyBuffer | null {
  const ids = p.account_ids?.length ? p.account_ids : p.account_id ? [p.account_id] : [];
  const accs = ids.map((id) => getRow(db, "accounts", id)).filter((a): a is NonNullable<typeof a> => !!a && !a.deleted);
  if (!accs.length) return null;
  const currency = accs[0]!.currency;
  const missing = new Set<string>();
  const inBase = (minor: number, from: string): number | null => {
    if (from === currency) return minor;
    const r = latestCachedRate(db, from, currency);
    if (!r) { missing.add(from); return null; }
    return convertMinor(minor, from, currency, r.rate);
  };

  const cats = listRows(db, "categories", "1=1") as Category[];
  const chosen = (p.category_ids ?? []).filter((id) => cats.some((c) => c.id === id && !c.deleted));
  const basis = chosen.length ? "chosen" as const : "important" as const;
  let counted: (id: string) => boolean;
  if (basis === "chosen") {
    const scope = new Set<string>();
    const add = (id: string) => { if (scope.has(id)) return; scope.add(id); for (const c of cats) if (c.parent_id === id) add(c.id); };
    chosen.forEach(add);
    counted = (id) => scope.has(id);
  } else {
    const level = categoryImportance(cats);
    counted = (id) => level.get(id) === 3;
  }

  const months = p.months === 0 ? 0 : Math.max(1, Math.round(p.months ?? 3));
  const extra = Math.max(0, Math.min(100, Math.round(p.extra_pct ?? 0)));
  const windows = recentPeriods(o.today, o.startDay, HISTORY_PERIODS + 1).slice(0, -1);
  let essential = 0;
  for (const w of windows) {
    for (const s of categorySpend(db, w.start, w.end, undefined)) {
      if (!s.category_id || !counted(s.category_id)) continue;
      essential += inBase(-s.spent_minor, s.currency) ?? 0;
    }
  }
  const base_minor = Math.round(essential / windows.length);
  const essential_minor = Math.round((base_minor * (100 + extra)) / 100);
  let have_minor = 0;
  for (const a of accs) have_minor += inBase(accountBalanceMinor(db, a.id, { includePending: true }), a.currency) ?? 0;
  const target_minor = essential_minor * months;
  return {
    currency, essential_minor, base_minor, extra_pct: extra, have_minor, months_wanted: months, target_minor,
    months_covered: essential_minor > 0 ? Math.max(0, have_minor) / essential_minor : null,
    ratio: target_minor > 0 ? Math.max(0, Math.min(1, have_minor / target_minor)) : 0,
    periods: windows.length, account_ids: accs.map((a) => a.id), basis, missing: [...missing],
    no_essentials: basis === "important" && !cats.some((c) => !c.deleted && counted(c.id)),
  };
}

export interface SafeToSpend {
  days: number;
  next: string;
  free: MoneyByCurrency[];
  committed: MoneyByCurrency[];
  safe: MoneyByCurrency[];
  per_day: MoneyByCurrency[];
  short: MoneyByCurrency[];
}

export function safeToSpend(db: SqlDriver, o: { today: string; startDay: number; accountIds?: string[]; budgetAccount: string | null }): SafeToSpend {
  const { start, end } = budgetPeriod(o.today, o.startDay);
  const days = Math.max(1, daysUntil(o.today, end));
  const free = freeMoney(db, { start, end, accountIds: o.accountIds, budgetAccount: o.budgetAccount });
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const budgets = activeBudgets(db, end, o.budgetAccount).filter((b) => b.in_planned !== 0);
  const covers = (c: { currency: string; category_id: string | null; tag_ids: string[] }) => budgets.some((b) => b.currency === c.currency && (
    b.tag_id ? c.tag_ids.includes(b.tag_id) : !budgetCategoryIds(b).length || (c.category_id !== null && inBudgetScope(budgetCategoryIds(b), cats, c.category_id))));
  const owed = new Map<string, number>();
  for (const c of commitments(db, { start: o.today, end, accountIds: o.accountIds })) if (covers(c)) owed.set(c.currency, (owed.get(c.currency) ?? 0) + c.minor);
  const left = free.map((f) => ({ currency: f.currency, minor: f.minor - (owed.get(f.currency) ?? 0) }));
  const safe = left.map((l) => ({ currency: l.currency, minor: Math.max(0, l.minor) }));
  const short = left.filter((l) => l.minor < 0).map((l) => ({ currency: l.currency, minor: -l.minor }));
  return {
    days, next: end, free, committed: [...owed].map(([currency, minor]) => ({ currency, minor })), safe, short,
    per_day: safe.map((s) => ({ currency: s.currency, minor: Math.round(s.minor / days) })),
  };
}

export interface ChecklistItem {
  key: string;
  category_id: string; name: string; done: boolean; spent_minor: number; currency: string | null;
  tag_id: string | null;
  rule_id: string | null;
  icon: string | null;
  due: string | null;
  occurrences: { paid: number; total: number } | null;
  ticked: boolean;
  expected_minor: number | null;
  expected_currency: string | null;
  previous: { total_minor: number; count: number; currency: string } | null;
  last: { id: string; amount_minor: number; currency: string; date: string; tag_ids: string[]; notes: string | null; account_id: string; payee: string | null } | null;
}

export function categoryChecklist(db: SqlDriver, p: InsightParams, o: { start: string; end: string; accountIds?: string[] }): ChecklistItem[] {
  const all = listRows(db, "categories", "deleted=0", [], "sort, name");
  const cats = new Map(all.map((c) => [c.id, c]));
  const accounts = new Map(listRows(db, "accounts", "1=1").map((a) => [a.id, a]));
  const kidsOf = (id: string) => all.filter((c) => c.parent_id === id).map((c) => c.id);
  const inAccounts = (accountId: string) => !o.accountIds?.length || o.accountIds.includes(accountId);
  const period = (listRows(db, "transactions", "deleted=0 AND transfer_id IS NULL AND person_id IS NULL AND amount_minor<0 AND date>=? AND date<?", [o.start, o.end]) as Transaction[]).filter((t) => inAccounts(t.account_id));
  const lastOf = (txs: Transaction[]) => {
    const t = txs.find((x) => x.date < o.start) ?? txs[0];
    return t ? { id: t.id, amount_minor: t.amount_minor, currency: accounts.get(t.account_id)?.currency ?? "", date: t.date, tag_ids: tagIdsOf(t), notes: t.notes, account_id: t.account_id, payee: t.payee } : null;
  };
  const prevStart = addPeriod(o.start.slice(0, 10), "monthly", -1);
  const scopes = new Map<string, string[]>();
  const line = (key: string, id: string, scope: string[], tagId: string | null): ChecklistItem | null => {
    const c = cats.get(id); if (!c) return null;
    scopes.set(key, scope);
    const hit = (t: Transaction) => !!t.category_id && scope.includes(t.category_id) && (!tagId || tagIdsOf(t).includes(tagId));
    const rows = period.filter(hit);
    const history = (listRows(db, "transactions", `deleted=0 AND transfer_id IS NULL AND person_id IS NULL AND category_id IN (${scope.map(() => "?").join(",")})`, scope, "date DESC") as Transaction[]).filter((t) => !tagId || tagIdsOf(t).includes(tagId));
    const last = lastOf(history);
    const before = last ? history.filter((t) => t.amount_minor < 0 && t.date >= prevStart && t.date < o.start && inAccounts(t.account_id) && accounts.get(t.account_id)?.currency === last.currency) : [];
    const previous = before.length > 1 ? { total_minor: before.reduce((a, t) => a - t.amount_minor, 0), count: before.length, currency: last!.currency } : null;
    const expected = previous ? previous.total_minor : last ? Math.abs(last.amount_minor) : null;
    return {
      key, category_id: id, name: c.name, done: rows.length > 0, spent_minor: rows.reduce((a, t) => a - t.amount_minor, 0),
      currency: rows[0] ? accounts.get(rows[0].account_id)?.currency ?? null : null, tag_id: tagId, rule_id: null, icon: null, due: null, occurrences: null, ticked: false, last, previous,
      expected_minor: !rows.length && expected ? expected : null, expected_currency: !rows.length && last ? last.currency : null,
    };
  };
  const seen = new Set<string>();
  const out: ChecklistItem[] = [];
  const ticked = new Set(p.ticked?.period === o.start ? p.ticked.keys : []);
  const push = (item: ChecklistItem | null) => {
    if (!item || seen.has(item.key)) return;
    seen.add(item.key);
    out.push(!item.done && ticked.has(item.key) ? { ...item, done: true, ticked: true, expected_minor: null, expected_currency: null } : item);
  };
  for (const id of p.category_ids ?? []) {
    const tags = p.category_tags?.[id] ?? [];
    const kids = kidsOf(id);
    if (tags.length) for (const tag of tags) push(line(`${id}#${tag}`, id, [id, ...kids], tag));
    else if (kids.length) for (const k of kids) push(line(k, k, [k, ...kidsOf(k)], null));
    else push(line(id, id, [id], null));
  }
  if (p.include_recurring) {
    const excluded = new Set(p.exclude_rule_ids ?? []);
    const rules = (listRows(db, "recurring_rules", "deleted=0 AND active=1 AND amount_minor<0", [], "next_date") as RecurringRule[]).filter((r) => inAccounts(r.account_id) && !excluded.has(r.id));
    for (const r of rules) {
      const posted = period.filter((t) => t.recurring_id === r.id);
      const owed = occurrencesBetween(r, "", o.end);
      if (!posted.length && !owed.length) continue;
      const c = r.category_id ? cats.get(r.category_id) : undefined;
      const currency = accounts.get(r.account_id)?.currency ?? null;
      push({
        key: `rule:${r.id}`, category_id: r.category_id ?? "", name: r.payee || c?.name || "Recurring",
        done: !owed.length, spent_minor: posted.reduce((a, t) => a - t.amount_minor, 0),
        currency, tag_id: null, rule_id: r.id, icon: shownPaymentIcon(r), due: owed[0] ?? null, last: null, previous: null,
        occurrences: { paid: posted.length, total: posted.length + owed.length }, ticked: false,
        expected_minor: owed.length ? owed.length * Math.abs(r.amount_minor) : null, expected_currency: owed.length ? currency : null,
      });
    }
    const covered = new Set(out.filter((i) => i.rule_id && i.category_id).map((i) => i.category_id));
    return out.filter((i) => i.rule_id || i.tag_id || !(scopes.get(i.key) ?? [i.category_id]).some((id) => covered.has(id)));
  }
  return out;
}

export function withChecklistTick(p: InsightParams, period: string, key: string, on: boolean): InsightParams {
  const keys = new Set(p.ticked?.period === period ? p.ticked.keys : []);
  if (on) keys.add(key); else keys.delete(key);
  const { ticked: _, ...rest } = p;
  return keys.size ? { ...rest, ticked: { period, keys: [...keys] } } : rest;
}

export interface ChecklistTotal { currency: string; paid_minor: number; expected_minor: number }

export function checklistTotals(items: ChecklistItem[]): ChecklistTotal[] {
  const out = new Map<string, ChecklistTotal>();
  const at = (c: string) => { let x = out.get(c); if (!x) { x = { currency: c, paid_minor: 0, expected_minor: 0 }; out.set(c, x); } return x; };
  for (const i of items) {
    if (i.currency && i.spent_minor) at(i.currency).paid_minor += i.spent_minor;
    if (i.expected_currency && i.expected_minor) at(i.expected_currency).expected_minor += i.expected_minor;
  }
  return [...out.values()];
}

const PER_YEAR: Record<Frequency, number> = { daily: 365, weekly: 52, monthly: 12, yearly: 1 };

export interface SubscriptionLine { rule: RecurringRule; title: string; currency: string; yearly_minor: number; per_period: string; included: boolean }

export function periodLabel(f: Frequency, interval: number): string {
  const unit = f === "daily" ? "day" : f === "weekly" ? "week" : f === "monthly" ? "month" : "year";
  return interval > 1 ? `every ${interval} ${unit}s` : `per ${unit}`;
}

export function subscriptionsPerYear(db: SqlDriver, p: InsightParams = {}): { lines: SubscriptionLine[]; totals: MoneyByCurrency[] } {
  const accounts = new Map(listRows(db, "accounts", "1=1").map((a) => [a.id, a]));
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const excluded = new Set(p.exclude_rule_ids ?? []);
  const lines = (listRows(db, "recurring_rules", "deleted=0 AND active=1 AND amount_minor<0") as RecurringRule[]).map((r) => ({
    rule: r, title: r.payee || (r.category_id ? cats.get(r.category_id)?.name : null) || "Recurring",
    currency: accounts.get(r.account_id)?.currency ?? "", yearly_minor: Math.round((Math.abs(r.amount_minor) * PER_YEAR[r.frequency]) / Math.max(1, r.interval)),
    per_period: periodLabel(r.frequency, r.interval), included: !excluded.has(r.id),
  })).sort((a, b) => b.yearly_minor - a.yearly_minor);
  const totals = new Map<string, number>();
  for (const l of lines) if (l.included) totals.set(l.currency, (totals.get(l.currency) ?? 0) + l.yearly_minor);
  return { lines, totals: [...totals].map(([currency, minor]) => ({ currency, minor })) };
}

export function templateFromTransaction(t: { category_id: string | null; tag_ids: string; notes: string | null; amount_minor: number; account_id: string }): UpcomingTemplate {
  return { category_id: t.category_id, tag_ids: tagIdsOf(t), notes: t.notes?.split("\n")[0]?.trim() || null, amount_minor: t.amount_minor, account_id: t.account_id };
}

export interface UpcomingItem { template: UpcomingTemplate; done: boolean; matched_id: string | null; currency: string; category_name: string | null; tag_names: string[] }

export function upcomingPayments(db: SqlDriver, p: InsightParams, o: { start: string; end: string }): UpcomingItem[] {
  const accounts = new Map(listRows(db, "accounts", "1=1").map((a) => [a.id, a]));
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  const tags = new Map(listRows(db, "tags", "1=1").map((t) => [t.id, t]));
  const txs = listRows(db, "transactions", "deleted=0 AND transfer_id IS NULL AND person_id IS NULL AND date>=? AND date<?", [o.start, o.end], "date DESC");
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  return (p.templates ?? []).map((tpl) => {
    const hit = txs.find((t) => (t.category_id ?? null) === (tpl.category_id ?? null) && same(tagIdsOf(t), tpl.tag_ids) && normTitle(t.notes) === normTitle(tpl.notes));
    return { template: tpl, done: !!hit, matched_id: hit?.id ?? null, currency: accounts.get(tpl.account_id)?.currency ?? "",
      category_name: tpl.category_id ? cats.get(tpl.category_id)?.name ?? null : null, tag_names: tpl.tag_ids.map((id) => tags.get(id)?.name ?? "").filter(Boolean) };
  });
}

export interface RegularSpend { currency: string; average_minor: number; periods: number; last_minor: number; frequency: "weekly" | "monthly" }

export function regularSpending(db: SqlDriver, p: InsightParams, o: { today: string; accountIds?: string[] }): RegularSpend[] {
  const frequency = p.frequency ?? "monthly";
  return regularSeries(db, p, o).map((x) => ({ currency: x.currency, average_minor: x.average_minor, periods: x.periods, last_minor: x.points[x.points.length - 1]?.minor ?? 0, frequency }));
}

export { jsonIds as insightIds };
