import { humanDayTime, monthBounds, todayLocal } from "./dates";
import { shopName } from "@kopiyka/core";
import { t } from "@/i18n";
export type TxType = "expense" | "income" | "transfer";
export interface TxFilter {
  type: TxType | null;
  accounts: string[];
  categories: string[];
  tags: string[];
  payees: string[];
  places: string[];
  from: string | null;
  to: string | null;
  q: string;
  pending: boolean | null;
  upcoming: boolean | null;
  recurring: boolean | null;
}

export const EMPTY_FILTER: TxFilter = { type: null, accounts: [], categories: [], tags: [], payees: [], places: [], from: null, to: null, q: "", pending: null, upcoming: null, recurring: null };

export const ALL_TIME = "0000";

export function parseFilter(raw: string | undefined): TxFilter | null {
  if (!raw) return null;
  try { return { ...EMPTY_FILTER, ...(JSON.parse(raw) as Partial<TxFilter>) }; } catch { return null; }
}

export function sameFilter(a: TxFilter, b: TxFilter): boolean {
  return (Object.keys(a) as (keyof TxFilter)[]).every((k) => {
    const x = a[k], y = b[k];
    return Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((v, i) => v === y[i]) : x === y;
  });
}

export function wholeYear(from: string | null, to: string | null): number | null {
  if (!from || !to || !/^\d{4}-01-01$/.test(from)) return null;
  const y = Number(from.slice(0, 4));
  return to === `${y + 1}-01-01` ? y : null;
}

export function yearRange(y: number): { from: string; to: string } {
  return { from: `${y}-01-01`, to: `${y + 1}-01-01` };
}

export function rangeLabel(from: string | null, to: string | null): string {
  const year = wholeYear(from, to);
  if (year !== null) return String(year);
  if (from && to && from !== ALL_TIME && to === nextDay(from)) return humanDayTime(from);
  if (from && to && /-01$/.test(from) && to === monthBounds(from).end) return monthBounds(from).label;
  const open = !from || from === ALL_TIME;
  const last = to ? humanDayTime(prevDay(to)) : null;
  if (open && !last) return from === ALL_TIME ? t("transactions.range.allTime") : "";
  if (open) return t("transactions.range.until", { day: last! });
  if (!last) return t("transactions.range.since", { day: humanDayTime(from!) });
  return `${humanDayTime(from!)} → ${last}`;
}

export function nextDay(d: string): string { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10); }

export function prevDay(d: string): string { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return new Date(Date.UTC(y, m - 1, dd - 1)).toISOString().slice(0, 10); }

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(b);
  return a.every((x) => s.has(x));
}

export function activeCount(f: TxFilter, defaults?: { accounts?: string[]; period?: { start: string; end: string } | null }): number {
  const accounts = f.accounts.length && !sameSet(f.accounts, defaults?.accounts ?? []) ? 1 : 0;
  const p = defaults?.period;
  const rangeIsPeriod = !!p && f.from === p.start && f.to === p.end;
  const range = (f.from || f.to) && !rangeIsPeriod ? 1 : 0;
  return (f.type ? 1 : 0) + accounts + (f.categories.length ? 1 : 0) + (f.tags.length ? 1 : 0) + (f.payees?.length ? 1 : 0) + (f.places?.length ? 1 : 0) + range + (f.pending !== null ? 1 : 0) + (f.upcoming ? 1 : 0) + (f.recurring !== null ? 1 : 0);
}

export function buildWhere(f: TxFilter, period: { start: string; end: string } | null, today = todayLocal(), searchIds: string[] | null = null): { where: string; params: (string | number)[] } {
  const conds: string[] = []; const params: (string | number)[] = [];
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
  if (f.payees?.length) { conds.push(`trim(t.payee) IN (${f.payees.map(() => "?").join(",")})`); params.push(...f.payees); }
  if (f.places?.length) { conds.push(`trim(t.place) IN (${f.places.map(() => "?").join(",")})`); params.push(...f.places); }
  if (f.pending !== null) conds.push(`t.pending=${f.pending ? 1 : 0}`);
  if (f.recurring !== null) conds.push(`t.recurring_id IS ${f.recurring ? "NOT NULL" : "NULL"}`);
  if (f.q.trim() && searchIds) { conds.push("t.id IN (SELECT value FROM json_each(?))"); params.push(JSON.stringify(searchIds)); }
  return { where: conds.length ? conds.join(" AND ") : "1=1", params };
}

export function typeLabel(type: TxType): string {
  return type === "expense" ? t("transactions.filter.expenses") : type === "income" ? t("transactions.filter.income") : t("transactions.filter.transfers");
}

export interface FilterChip { key: string; icon: string; label: string; without: (f: TxFilter) => TxFilter }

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
  for (const [label, raws] of groupShops(f.payees ?? [])) out.push({ key: `p${label}`, icon: "storefront", label, without: (x) => ({ ...x, payees: (x.payees ?? []).filter((y) => !raws.includes(y)) }) });
  for (const place of f.places ?? []) out.push({ key: `l${place}`, icon: "mappin.and.ellipse", label: place, without: (x) => ({ ...x, places: (x.places ?? []).filter((y) => y !== place) }) });
  return out;
}

export function groupShops(payees: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const raw of payees) { const name = shopName(raw); out.set(name, [...(out.get(name) ?? []), raw]); }
  return out;
}
