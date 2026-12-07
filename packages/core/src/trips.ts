import type { SqlDriver } from "./db";
import { KopiykaError } from "./errors";
import type { Budget, Tag, TripKind } from "./models";
import { convertMinor } from "./money";
import { latestCachedRate } from "./rates";
import { createBudget, createTag, getRow, jsonIds, listRows, save, tagIdsOf, tagSpend } from "./repo";

export const TRIP_WHERE = "deleted=0 AND period='once' AND tag_id IS NOT NULL";

export function tripLimited(b: Pick<Budget, "amount_minor">): boolean {
  return b.amount_minor > 0;
}

export function tripKind(_b?: { kind?: string | null } | null): TripKind {
  return "event";
}

export function activeTrip(db: SqlDriver): Budget | null {
  return listRows(db, "budgets", `${TRIP_WHERE} AND ended IS NULL`, [], "starts DESC, rowid DESC")[0] ?? null;
}

export function listTrips(db: SqlDriver): Budget[] {
  return listRows(db, "budgets", TRIP_WHERE, [], "starts DESC, rowid DESC");
}

export function tripTagIds(db: SqlDriver): string[] {
  return db.all<{ tag_id: string }>(`SELECT DISTINCT tag_id FROM budgets WHERE ${TRIP_WHERE}`).map((r) => r.tag_id);
}

export function uncarriedTagIds(db: SqlDriver): Set<string> {
  const trips = db.all<{ tag_id: string }>(`SELECT DISTINCT tag_id FROM budgets WHERE period='once' AND tag_id IS NOT NULL`).map((r) => r.tag_id);
  const archived = db.all<{ id: string }>(`SELECT id FROM tags WHERE deleted=0 AND archived=1`).map((r) => r.id);
  return new Set([...trips, ...archived]);
}

export function carriedTagIds(tagIds: readonly string[], skip: ReadonlySet<string>): string[] {
  return tagIds.filter((id) => !skip.has(id));
}

export function localTime(d: Date = new Date()): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function tripTime(v: string | null | undefined): string | null {
  return v && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;
}

type TripClock = Pick<Budget, "starts" | "ends" | "start_time" | "end_time">;

export function tripStarted(b: TripClock, today = todayLocalDay(), now = localTime()): boolean {
  if (b.starts !== today) return b.starts < today;
  const at = tripTime(b.start_time);
  return !at || now >= at;
}

export function tripOver(b: TripClock, today = todayLocalDay(), now = localTime()): boolean {
  if (!b.ends) return false;
  if (b.ends !== today) return b.ends < today;
  const at = tripTime(b.end_time);
  return !!at && now >= at;
}

export function activeTripTagId(db: SqlDriver, today = todayLocalDay(), now = localTime()): string | null {
  const trip = activeTrip(db);
  return trip && tripStarted(trip, today, now) && !tripOver(trip, today, now) ? trip.tag_id ?? null : null;
}

export function withTripTag(db: SqlDriver, tagIds: string[], today?: string, now?: string): string[] {
  const t = activeTripTagId(db, today, now);
  return t && !tagIds.includes(t) ? [...tagIds, t] : tagIds;
}

export interface StartTrip {
  name: string;
  people?: string[];
  kind?: TripKind;
  currency: string;
  amount_minor: number;
  starts?: string;
  ends: string;
  start_time?: string | null;
  end_time?: string | null;
  today?: string;
}

export function startTrip(db: SqlDriver, p: StartTrip): { budget: Budget; tag: Tag } {
  if (activeTrip(db)) throw new KopiykaError("trip_running", "Travel mode is already on");
  const name = p.name.trim();
  if (!name) throw new KopiykaError("trip_name_required", "Name required");
  return db.transaction(() => {
    const tag = listRows(db, "tags", "deleted=0 AND lower(name)=lower(?)", [name])[0] ?? createTag(db, { name, color: tagColorFor(p.kind) });
    const starts = p.starts ?? todayLocalDay(p.today);
    const budget = createBudget(db, { tag_id: tag.id, period: "once", kind: "event", currency: p.currency, amount_minor: p.amount_minor, starts, ends: p.ends < starts ? starts : p.ends, account_id: null, category_id: null, people: p.people?.length ? JSON.stringify(p.people) : null, start_time: tripTime(p.start_time), end_time: tripTime(p.end_time) });
    return { budget, tag };
  });
}

function tagColorFor(kind: TripKind | undefined): string { return kind === "event" ? "#FF2D55" : "#0A84FF"; }

export interface PastTrip { name: string; kind?: TripKind; currency: string; amount_minor: number; starts: string; ends: string; people?: string[] }

export function addPastTrip(db: SqlDriver, p: PastTrip): { budget: Budget; tag: Tag } {
  const name = p.name.trim();
  if (!name) throw new KopiykaError("trip_name_required", "Name required");
  const ends = p.ends < p.starts ? p.starts : p.ends;
  return db.transaction(() => {
    const tag = listRows(db, "tags", "deleted=0 AND lower(name)=lower(?)", [name])[0] ?? createTag(db, { name, color: tagColorFor(p.kind) });
    const budget = createBudget(db, { tag_id: tag.id, period: "once", kind: "event", currency: p.currency, amount_minor: p.amount_minor, starts: p.starts, ends, ended: ends, account_id: null, category_id: null, people: p.people?.length ? JSON.stringify(p.people) : null });
    return { budget, tag };
  });
}

export function endFinishedTrips(db: SqlDriver, today = todayLocalDay(), now = localTime()): number {
  const over = listRows(db, "budgets", `${TRIP_WHERE} AND ended IS NULL AND ends IS NOT NULL AND ends <= ?`, [today]).filter((b) => tripOver(b, today, now));
  for (const b of over) save(db, "budgets", { ...b, ended: b.ends! < b.starts ? b.starts : b.ends });
  return over.length;
}

export function renameTrip(db: SqlDriver, budgetId: string, newName: string): Tag {
  const name = newName.trim();
  if (!name) throw new KopiykaError("trip_name_required", "Name required");
  const b = getRow(db, "budgets", budgetId);
  if (!b || b.deleted) throw new KopiykaError("trip_not_found", "Travel not found");
  return db.transaction(() => {
    const tag = b.tag_id ? getRow(db, "tags", b.tag_id) : null;
    const live = tag && !tag.deleted ? tag : null;
    if (live && live.name === name) return live;
    if (listRows(db, "tags", "deleted=0 AND lower(name)=lower(?) AND id<>?", [name, live?.id ?? ""]).length) throw new KopiykaError("trip_name_taken", "A tag with that name exists");
    if (live) return save(db, "tags", { ...live, name });
    const made = createTag(db, { name, color: tagColorFor(tripKind(b)) });
    save(db, "budgets", { ...b, tag_id: made.id });
    return made;
  });
}

export function daySpan(start: string, end: string, today: string, fmt: (day: string, month: number, year: number | null) => string): string {
  const [ys, ms, ds] = start.split("-").map(Number) as [number, number, number];
  const [ye, me, de] = end.split("-").map(Number) as [number, number, number];
  const year = (y: number) => (y === Number(today.slice(0, 4)) ? null : y);
  if (start >= end) return fmt(String(ds), ms, year(ys));
  if (ys === ye && ms === me) return fmt(`${ds}–${de}`, ms, year(ys));
  return `${fmt(String(ds), ms, year(ys))} – ${fmt(String(de), me, year(ye))}`;
}

export function nameWithDay(name: string, day: string): string {
  const base = name.trim();
  return base.includes(day) ? base : base ? `${base} ${day}` : day;
}

export function endTrip(db: SqlDriver, budgetId: string, day = todayLocalDay()): Budget {
  const b = getRow(db, "budgets", budgetId);
  if (!b) throw new KopiykaError("trip_not_found", "Travel not found");
  return save(db, "budgets", { ...b, ended: day < b.starts ? b.starts : day });
}

export function tagTransactions(db: SqlDriver, tagId: string, txIds: string[]): number {
  let n = 0;
  db.transaction(() => {
    for (const id of txIds) {
      const t = getRow(db, "transactions", id);
      if (!t || t.deleted || t.transfer_id || t.recurring_id) continue;
      const ids = tagIdsOf(t);
      if (ids.includes(tagId)) continue;
      save(db, "transactions", { ...t, tag_ids: JSON.stringify([...ids, tagId]) });
      n++;
    }
  });
  return n;
}

export interface TripStats {
  budget: Budget;
  tag: Tag | null;
  name: string | null;
  currency: string;
  limited: boolean;
  limit_minor: number;
  spent_minor: number;
  outside_minor: number;
  remaining_minor: number;
  unconverted: { currency: string; minor: number }[];
  by_category: { category_id: string | null; spent_minor: number }[];
  day: number;
  days: number;
  days_left: number;
  per_day_minor: number;
  allowance_minor: number | null;
  active: boolean;
  over: boolean;
}

export function cachedRateFor(db: SqlDriver): (from: string, to: string) => number | null {
  const memo = new Map<string, number | null>();
  return (from, to) => {
    if (from === to) return 1;
    const k = `${from}>${to}`;
    if (!memo.has(k)) memo.set(k, latestCachedRate(db, from, to)?.rate ?? null);
    return memo.get(k) ?? null;
  };
}

export function tripStats(db: SqlDriver, b: Budget, o: { today?: string; rateFor?: (from: string, to: string) => number | null } = {}): TripStats {
  const today = o.today ?? todayLocalDay();
  const rateFor = o.rateFor ?? cachedRateFor(db);
  const tag = b.tag_id ? getRow(db, "tags", b.tag_id) ?? null : null;
  const byCat = new Map<string | null, number>();
  const unconverted = new Map<string, number>();
  let spent = 0, during = 0, outside = 0;
  const convert = (currency: string, minor: number): number | null => {
    const rate = rateFor(currency, b.currency);
    if (rate == null) { unconverted.set(currency, (unconverted.get(currency) ?? 0) - minor); return null; }
    return -convertMinor(minor, currency, b.currency, rate);
  };
  if (b.tag_id) {
    for (const s of tagSpend(db, b.tag_id, { oneOff: true })) {
      const minor = convert(s.currency, s.spent_minor);
      if (minor === null) continue;
      spent += minor;
      byCat.set(s.category_id, (byCat.get(s.category_id) ?? 0) + minor);
    }
    for (const s of tagSpend(db, b.tag_id, { oneOff: true, fromIso: b.starts })) {
      const minor = convert(s.currency, s.spent_minor);
      if (minor !== null) during += minor; else unconverted.set(s.currency, (unconverted.get(s.currency) ?? 0) + s.spent_minor);
    }
    const ids = jsonIds(b.outside_ids);
    if (ids.length) {
      const rows = db.all<{ category_id: string | null; currency: string; amount_minor: number; date: string }>(
        `SELECT t.category_id, a.currency, t.amount_minor, t.date FROM transactions t JOIN accounts a ON a.id=t.account_id
         WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND t.recurring_id IS NULL AND t.amount_minor<0 AND t.tag_ids LIKE ? AND t.id IN (${ids.map(() => "?").join(",")})`,
        [`%"${b.tag_id}"%`, ...ids]);
      for (const r of rows) {
        const rate = rateFor(r.currency, b.currency);
        if (rate == null) { unconverted.set(r.currency, (unconverted.get(r.currency) ?? 0) + r.amount_minor); continue; }
        const minor = -convertMinor(r.amount_minor, r.currency, b.currency, rate);
        spent -= minor; outside += minor;
        if (r.date >= b.starts) during -= minor;
        const left = (byCat.get(r.category_id) ?? 0) - minor;
        if (left > 0) byCat.set(r.category_id, left); else byCat.delete(r.category_id);
      }
    }
  }
  for (const [k, v] of unconverted) if (!v) unconverted.delete(k);
  const ends = b.ends ?? b.starts;
  const last = b.ended && b.ended < ends ? b.ended : ends;
  const days = Math.max(1, daysBetween(b.starts, last) + 1);
  const active = b.ended == null;
  const cur = active ? today : b.ended!;
  const day = Math.max(1, Math.min(days, daysBetween(b.starts, cur) + 1));
  const elapsed = Math.max(1, daysBetween(b.starts, cur) + 1);
  const from = today < b.starts ? b.starts : today;
  const daysLeft = active && from <= ends ? daysBetween(from, ends) + 1 : 0;
  const limited = tripLimited(b);
  const remaining = limited ? b.amount_minor - spent : 0;
  return {
    budget: b, tag, name: tag?.name ?? null, currency: b.currency, limited, limit_minor: b.amount_minor, spent_minor: spent, remaining_minor: remaining,
    outside_minor: outside,
    unconverted: [...unconverted].map(([currency, minor]) => ({ currency, minor })),
    by_category: [...byCat].map(([category_id, spent_minor]) => ({ category_id, spent_minor })).sort((x, y) => y.spent_minor - x.spent_minor),
    day, days, days_left: daysLeft, per_day_minor: Math.round(during / elapsed),
    allowance_minor: limited && daysLeft > 0 ? Math.round(remaining / daysLeft) : null,
    active, over: limited && spent > b.amount_minor,
  };
}

export function daysBetween(a: string, b: string): number {
  const d = (s: string) => { const [y, m, dd] = s.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, dd); };
  return Math.round((d(b) - d(a)) / 86_400_000);
}

export function todayLocalDay(d: Date | string = new Date()): string {
  if (typeof d === "string") return d;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function defaultTripEnd(starts: string): string { return starts; }

export interface TripYear<T> { year: string; items: T[]; totals: { currency: string; minor: number }[] }

export function tripYears<T extends { starts: string; currency: string; spent_minor: number }>(items: T[]): TripYear<T>[] {
  const years = new Map<string, TripYear<T>>();
  for (const it of items) {
    const year = it.starts.slice(0, 4);
    const y = years.get(year) ?? { year, items: [], totals: [] };
    y.items.push(it);
    const total = y.totals.find((x) => x.currency === it.currency);
    if (total) total.minor += it.spent_minor; else y.totals.push({ currency: it.currency, minor: it.spent_minor });
    years.set(year, y);
  }
  const out = [...years.values()].sort((a, b) => b.year.localeCompare(a.year));
  for (const y of out) {
    y.items.sort((a, b) => b.starts.localeCompare(a.starts));
    y.totals.sort((a, b) => b.minor - a.minor);
  }
  return out;
}
