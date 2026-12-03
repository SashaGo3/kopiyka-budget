/** Transaction filters: everything combinable. Serialised through picker results. */
import { humanDayTime, todayLocal } from "./dates";
import { t } from "@/i18n";
export type TxType = "expense" | "income" | "transfer";
export interface TxFilter {
  type: TxType | null;
  accounts: string[];
  categories: string[]; // parent or child ids; a parent includes its children
  tags: string[];
  from: string | null; // YYYY-MM-DD inclusive
  to: string | null;   // YYYY-MM-DD exclusive
  q: string;
  pending: boolean | null;
  /** true = only future-dated rows (planned, not yet due); null = no date restriction. */
  upcoming: boolean | null;
  /** true = only rows a recurring rule posted; false = only rows it did not; null = both. */
  recurring: boolean | null;
}

export const EMPTY_FILTER: TxFilter = { type: null, accounts: [], categories: [], tags: [], from: null, to: null, q: "", pending: null, upcoming: null, recurring: null };

/** "All time" sentinel for `from`: earlier than any real date. */
export const ALL_TIME = "0000";

/** Human label for a custom range; "" when the selected period applies. */
/** Two filters that select the same rows (lists compared in order, as the sheet writes them). */
export function sameFilter(a: TxFilter, b: TxFilter): boolean {
  return (Object.keys(a) as (keyof TxFilter)[]).every((k) => {
    const x = a[k], y = b[k];
    return Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((v, i) => v === y[i]) : x === y;
  });
}

export function rangeLabel(from: string | null, to: string | null): string {
  const open = !from || from === ALL_TIME;
  const last = to ? humanDayTime(prevDay(to)) : null;
  if (open && !last) return from === ALL_TIME ? t("transactions.range.allTime") : "";
  if (open) return t("transactions.range.until", { day: last! });
  if (!last) return t("transactions.range.since", { day: humanDayTime(from!) });
  return `${humanDayTime(from!)} → ${last}`;
}

/** The day after a YYYY-MM-DD: the exclusive `to` bound that ends a range on that day. */
export function nextDay(d: string): string { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10); }

/** The day before an exclusive `to` bound, for display. */
export function prevDay(d: string): string { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, dd - 1)).toISOString().slice(0, 10); }

/** Same members, order ignored. */
function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(b);
  return a.every((x) => s.has(x));
}

/**
 * How many filters the badge should show: only the ones narrowing the screen *beyond its default
 * state*, so the badge means "you filtered this" rather than "a filter object exists".
 *
 * Two things are the default, not a choice: the accounts inherited from the Budgets scope pill
 * (`defaults.accounts`), and the period the screen is already showing — picking exactly that month
 * in the filter sheet leaves the same rows on screen, so it should not read as an active filter.
 */
export function activeCount(f: TxFilter, defaults?: { accounts?: string[]; period?: { start: string; end: string } | null }): number {
  const accounts = f.accounts.length && !sameSet(f.accounts, defaults?.accounts ?? []) ? 1 : 0;
  const p = defaults?.period;
  const rangeIsPeriod = !!p && f.from === p.start && f.to === p.end;
  const range = (f.from || f.to) && !rangeIsPeriod ? 1 : 0;
  return (f.type ? 1 : 0) + accounts + (f.categories.length ? 1 : 0) + (f.tags.length ? 1 : 0) + range + (f.pending !== null ? 1 : 0) + (f.upcoming ? 1 : 0) + (f.recurring !== null ? 1 : 0);
}

/** SQL for the transactions query in TransactionList (aliases t, a, c, p). `searchIds` is what `useSearchIds(f.q)` found. */
export function buildWhere(f: TxFilter, period: { start: string; end: string } | null, today = todayLocal(), searchIds: string[] | null = null): { where: string; params: (string | number)[] } {
  const conds: string[] = []; const params: (string | number)[] = [];
  // Upcoming looks past the selected month: only an explicit "to" bounds it.
  const from = f.from ?? period?.start ?? null, to = f.to ?? (f.upcoming ? null : period?.end ?? null);
  if (f.upcoming) { conds.push("substr(t.date,1,10)>?"); params.push(today); }
  if (from) { conds.push("t.date>=?"); params.push(from); }
  if (to) { conds.push("t.date<?"); params.push(to); }
  if (f.type === "expense") conds.push("t.transfer_id IS NULL AND t.amount_minor<0");
  if (f.type === "income") conds.push("t.transfer_id IS NULL AND t.amount_minor>0");
  if (f.type === "transfer") conds.push("t.transfer_id IS NOT NULL");
  if (f.accounts.length) { conds.push(`t.account_id IN (${f.accounts.map(() => "?").join(",")})`); params.push(...f.accounts); }
  if (f.categories.length) {
    const ph = f.categories.map(() => "?").join(",");
    if (f.categories.includes("none")) conds.push(`(t.category_id IS NULL OR t.category_id IN (${ph}) OR c.parent_id IN (${ph}))`);
    else conds.push(`(t.category_id IN (${ph}) OR c.parent_id IN (${ph}))`);
    params.push(...f.categories, ...f.categories);
  }
  for (const tag of f.tags) { conds.push("t.tag_ids LIKE ?"); params.push(`%"${tag}"%`); }
  if (f.pending !== null) conds.push(`t.pending=${f.pending ? 1 : 0}`);
  if (f.recurring !== null) conds.push(`t.recurring_id IS ${f.recurring ? "NOT NULL" : "NULL"}`);
  // What is typed is matched in JS (lib/search.ts: tags, trips, debts, folders, typos, any alphabet),
  // and arrives here as the ids it found.
  if (f.q.trim() && searchIds) { conds.push("t.id IN (SELECT value FROM json_each(?))"); params.push(JSON.stringify(searchIds)); }
  return { where: conds.length ? conds.join(" AND ") : "1=1", params };
}

export function typeLabel(type: TxType): string {
  return type === "expense" ? t("transactions.filter.expenses") : type === "income" ? t("transactions.filter.income") : t("transactions.filter.transfers");
}

/** One active filter as a chip: what kind it is (its symbol), what it says, and the filter without it. */
export interface FilterChip { key: string; icon: string; label: string; without: (f: TxFilter) => TxFilter }

/**
 * Every filter in force, one chip each, in the order the filter sheet asks them: the strip over the
 * list and the sheet's own summary read from this one list, so they never disagree. Accounts that
 * are only the screen's own scope (`scopeAccounts`) are not a filter and get no chip.
 */
export function filterChips(f: TxFilter, names: { account: (id: string) => string; category: (id: string) => string; tag: (id: string) => string }, scopeAccounts: string[] = []): FilterChip[] {
  const out: FilterChip[] = [];
  if (f.type) out.push({ key: "type", icon: f.type === "expense" ? "arrow.up.right" : f.type === "income" ? "arrow.down.left" : "arrow.left.arrow.right", label: typeLabel(f.type), without: (x) => ({ ...x, type: null }) });
  if (f.upcoming) out.push({ key: "status", icon: "calendar.badge.clock", label: t("transactions.filter.upcoming"), without: (x) => ({ ...x, upcoming: null }) });
  else if (f.pending !== null) out.push({ key: "status", icon: f.pending ? "clock" : "checkmark.circle", label: f.pending ? t("transactions.filter.pending") : t("transactions.filter.completed"), without: (x) => ({ ...x, pending: null }) });
  if (f.from || f.to) out.push({ key: "range", icon: "calendar", label: rangeLabel(f.from, f.to), without: (x) => ({ ...x, from: null, to: null }) });
  if (f.recurring !== null) out.push({ key: "recurring", icon: f.recurring ? "repeat" : "1.circle", label: f.recurring ? t("transactions.filter.recurring") : t("transactions.filter.oneOff"), without: (x) => ({ ...x, recurring: null }) });
  if (!(scopeAccounts.length && sameSet(f.accounts, scopeAccounts)))
    for (const id of f.accounts) out.push({ key: `a${id}`, icon: "creditcard", label: names.account(id), without: (x) => ({ ...x, accounts: x.accounts.filter((y) => y !== id) }) });
  for (const id of f.categories) out.push({ key: `c${id}`, icon: "folder", label: id === "none" ? t("common.noCategory") : names.category(id), without: (x) => ({ ...x, categories: x.categories.filter((y) => y !== id) }) });
  for (const id of f.tags) out.push({ key: `t${id}`, icon: "number", label: names.tag(id), without: (x) => ({ ...x, tags: x.tags.filter((y) => y !== id) }) });
  return out;
}
