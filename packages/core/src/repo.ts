import type { SqlDriver, SqlParam, Row } from "./db";
import { nowMs } from "./db";
import { newId } from "./ids";
import { getMeta, setMeta } from "./schema";
import { DEFAULT_ACCOUNT_GROUP, DEFAULT_DEBT_NOTIFY_TIME } from "./models";
import type { Account, Budget, Category, Debt, Insight, Person, RecurringRule, RowByTable, Synced, SyncedTable, Tag, Transaction } from "./models";
import { SYNCED_TABLES } from "./models";
import { isPlaceless } from "./categoryTypes";

export const TABLE_COLUMNS: Record<SyncedTable, string[]> = {
  accounts: ["name", "currency", "type", "group_name", "icon", "color", "sort", "archived", "include_in_net_worth", "opening_balance_minor", "numbers", "deposit"],
  categories: ["name", "parent_id", "icon", "color", "sort", "kind", "description", "archived", "importance", "preset", "type", "names"],
  tags: ["name", "color", "category_ids", "archived"],
  transactions: ["account_id", "date", "amount_minor", "category_id", "payee", "notes", "tag_ids", "pending", "transfer_id",
    "entered_amount_minor", "entered_currency", "exchange_rate", "recurring_id", "lat", "lon", "place", "photo", "source", "refunded_minor", "bank_ref", "debt_id", "bank_note", "person_id", "share_of", "items", "to_split", "split_draft", "split_of"],
  recurring_rules: ["account_id", "amount_minor", "category_id", "payee", "notes", "tag_ids", "frequency", "interval",
    "start_date", "end_date", "next_date", "notify", "notify_days_before", "auto_post", "active", "time_of_day", "wait_days", "match_payee", "icon"],
  budgets: ["category_id", "category_ids", "currency", "amount_minor", "period", "starts", "start_day", "account_id", "tag_id", "ends", "ended", "name", "sort", "in_planned", "outside_ids", "kind", "people", "start_time", "end_time", "icon", "photo"],
  insights: ["kind", "params", "sort"],
  debts: ["person", "direction", "amount_minor", "currency", "account_id", "opened_date", "due_date", "notes", "settled_date", "notify", "notify_time", "transaction_id", "person_id", "other_id", "items", "share_of", "category_id"],
  people: ["name", "contact_id", "color", "sort", "archived", "group_id"],
};

export function isSyncedTable(t: string): t is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(t);
}

export function upsertRaw<T extends SyncedTable>(db: SqlDriver, table: T, row: RowByTable[T]): void {
  const r = row as unknown as Record<string, SqlParam | undefined>;
  const cols = ["id", "updated_at", "deleted", ...TABLE_COLUMNS[table].filter((c) => r[c] !== undefined)];
  const values = cols.map((c) => r[c]!);
  const sets = cols.filter((c) => c !== "id").map((c) => `${c}=excluded.${c}`).join(", ");
  db.run(
    `INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})
     ON CONFLICT(id) DO UPDATE SET ${sets}`,
    values,
  );
}

export function getRow<T extends SyncedTable>(db: SqlDriver, table: T, id: string): RowByTable[T] | undefined {
  return db.get(`SELECT * FROM ${table} WHERE id=?`, [id]) as unknown as RowByTable[T] | undefined;
}

export function listRows<T extends SyncedTable>(db: SqlDriver, table: T, where = "deleted=0", params: SqlParam[] = [], orderBy = "rowid"): RowByTable[T][] {
  return db.all(`SELECT * FROM ${table} WHERE ${where} ORDER BY ${orderBy}`, params) as unknown as RowByTable[T][];
}

export function save<T extends SyncedTable>(db: SqlDriver, table: T, input: Omit<RowByTable[T], keyof Synced> & Partial<Synced>): RowByTable[T] {
  const row = { ...input, id: input.id ?? newId(), updated_at: nowMs(), deleted: input.deleted ?? 0 } as RowByTable[T];
  db.transaction(() => {
    upsertRaw(db, table, row);
    db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)`, [table, row.id]);
  });
  return row;
}

export function remove(db: SqlDriver, table: SyncedTable, id: string): void {
  db.transaction(() => {
    db.run(`UPDATE ${table} SET deleted=1, updated_at=? WHERE id=?`, [nowMs(), id]);
    db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)`, [table, id]);
  });
}

export function eraseAll(db: SqlDriver, opts: { everywhere: boolean }): void {
  db.transaction(() => {
    for (const t of SYNCED_TABLES) {
      if (opts.everywhere) {
        db.run(`UPDATE ${t} SET deleted=1, updated_at=? WHERE deleted=0`, [nowMs()]);
        db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) SELECT ?, id FROM ${t}`, [t]);
      } else db.run(`DELETE FROM ${t}`);
    }
    if (!opts.everywhere) { db.run(`DELETE FROM sync_outbox`); db.run(`DELETE FROM change_log`); db.run(`DELETE FROM meta WHERE key='last_pulled_seq'`); }
    db.run(`DELETE FROM meta WHERE key IN ('budget_scope', 'current_account', 'onboarded')`);
  });
}

export function createAccount(db: SqlDriver, a: Partial<Account> & Pick<Account, "name" | "currency">): Account {
  return save(db, "accounts", {
    type: "bank", icon: null, color: null, sort: 0, archived: 0, include_in_net_worth: 1, opening_balance_minor: 0, numbers: "[]", ...a,
    group_name: a.group_name?.trim() || DEFAULT_ACCOUNT_GROUP,
  } as Account);
}

export function createCategory(db: SqlDriver, c: Partial<Category> & Pick<Category, "name">): Category {
  const sort = c.sort ?? (db.get<{ n: number | null }>(`SELECT MAX(sort) AS n FROM categories`)?.n ?? -1) + 1;
  return save(db, "categories", { parent_id: null, icon: null, color: null, kind: "expense", description: null, archived: 0, importance: 0, preset: null, type: null, ...c, sort } as Category);
}

export function createTag(db: SqlDriver, t: Partial<Tag> & Pick<Tag, "name">): Tag {
  return save(db, "tags", { color: null, category_ids: "[]", archived: 0, ...t } as Tag);
}

export function createTransaction(db: SqlDriver, t: Partial<Transaction> & Pick<Transaction, "account_id" | "date" | "amount_minor">): Transaction {
  return save(db, "transactions", {
    category_id: null, payee: null, notes: null, tag_ids: "[]", pending: 0, transfer_id: null,
    entered_amount_minor: null, entered_currency: null, exchange_rate: null, recurring_id: null, lat: null, lon: null, place: null, photo: null,
    source: null, refunded_minor: 0, bank_ref: null, debt_id: null, bank_note: null, person_id: null, share_of: null, items: null, to_split: 0, split_of: null, ...t,
  } as Transaction);
}

export function photoInUse(db: SqlDriver, name: string, except?: string): boolean {
  const row = db.get<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM transactions WHERE photo=? AND deleted=0 AND id<>?) + (SELECT COUNT(*) FROM budgets WHERE photo=? AND deleted=0 AND id<>?) AS n`,
    [name, except ?? "", name, except ?? ""]);
  return !!row?.n;
}

export function photoNames(db: SqlDriver, opts: { live?: boolean } = {}): string[] {
  const live = opts.live ? " AND deleted=0" : "";
  return db.all<{ photo: string }>(
    `SELECT photo FROM transactions WHERE photo IS NOT NULL AND photo<>''${live} UNION SELECT photo FROM budgets WHERE photo IS NOT NULL AND photo<>''${live}`).map((r) => r.photo);
}

export function createRecurring(db: SqlDriver, r: Partial<RecurringRule> & Pick<RecurringRule, "account_id" | "amount_minor" | "frequency" | "start_date">): RecurringRule {
  return save(db, "recurring_rules", {
    category_id: null, payee: null, notes: null, tag_ids: "[]", interval: 1, end_date: null,
    next_date: r.start_date, notify: 1, notify_days_before: 1, auto_post: 0, active: 1, time_of_day: "09:00", wait_days: null, match_payee: null, ...r,
  } as RecurringRule);
}

export function createBudget(db: SqlDriver, b: Partial<Budget> & Pick<Budget, "currency" | "amount_minor" | "starts">): Budget {
  return save(db, "budgets", scopedBudget({ category_id: null, category_ids: "[]", tag_id: null, period: "monthly", start_day: 1, account_id: null, ends: null, ended: null, name: null, sort: 0, in_planned: 1, outside_ids: "[]", kind: null, ...b } as Budget));
}

export function budgetCategoryIds(b: { category_id: string | null; category_ids?: string | null }): string[] {
  const ids = jsonIds(b.category_ids ?? null);
  return ids.length ? ids : b.category_id ? [b.category_id] : [];
}

export function scopedBudget<T extends { category_id: string | null; category_ids?: string | null }>(b: T): T {
  const ids = budgetCategoryIds(b);
  return { ...b, category_ids: JSON.stringify(ids), category_id: ids[0] ?? null };
}

export function inBudgetScope(ids: string[], cats: Map<string, { parent_id: string | null }>, cid: string | null): boolean {
  if (!ids.length) return true;
  if (cid === null) return ids.includes("none");
  return ids.includes(cid) || ids.includes(cats.get(cid)?.parent_id ?? "");
}

export function createInsight(db: SqlDriver, i: Partial<Insight> & Pick<Insight, "kind">): Insight {
  return save(db, "insights", { params: "{}", sort: 0, ...i } as Insight);
}

export function createPerson(db: SqlDriver, p: Partial<Person> & Pick<Person, "name">): Person {
  const sort = p.sort ?? (db.get<{ n: number | null }>(`SELECT MAX(sort) AS n FROM people`)?.n ?? -1) + 1;
  return save(db, "people", { contact_id: null, color: null, archived: 0, ...p, name: p.name.trim(), sort } as Person);
}

export function createDebt(db: SqlDriver, d: Partial<Debt> & Pick<Debt, "person" | "amount_minor" | "currency" | "opened_date">): Debt {
  return save(db, "debts", { direction: "owed_to_me", account_id: null, due_date: null, notes: null, settled_date: null, notify: 1, notify_time: DEFAULT_DEBT_NOTIFY_TIME, transaction_id: null, ...d } as Debt);
}

export function createTransfer(db: SqlDriver, p: {
  from_account_id: string; to_account_id: string; date: string;
  from_amount_minor: number; to_amount_minor: number;
  from_currency: string; to_currency: string;
  category_id?: string | null; tag_ids?: string; notes?: string | null; pending?: 0 | 1;
  keep?: { row: Transaction; leg: "out" | "in" };
}): { out: Transaction; in: Transaction; transfer_id: string } {
  const transfer_id = newId();
  const cross = p.from_currency !== p.to_currency;
  const rate = cross ? (p.to_amount_minor / p.from_amount_minor) : null;
  const kept = (leg: "out" | "in"): Partial<Transaction> => (p.keep?.leg === leg ? { ...p.keep.row, refunded_minor: 0, deleted: 0 } : {});
  return db.transaction(() => {
    const out = createTransaction(db, {
      ...kept("out"),
      account_id: p.from_account_id, date: p.date, amount_minor: -p.from_amount_minor, transfer_id,
      category_id: p.category_id ?? null, tag_ids: p.tag_ids ?? "[]", notes: p.notes ?? null, pending: p.pending ?? 0,
      entered_amount_minor: cross ? p.to_amount_minor : null, entered_currency: cross ? p.to_currency : null,
      exchange_rate: rate,
    });
    const inn = createTransaction(db, {
      ...kept("in"),
      account_id: p.to_account_id, date: p.date, amount_minor: p.to_amount_minor, transfer_id,
      category_id: p.category_id ?? null, tag_ids: p.tag_ids ?? "[]", notes: p.notes ?? null, pending: p.pending ?? 0,
      entered_amount_minor: cross ? p.from_amount_minor : null, entered_currency: cross ? p.from_currency : null,
      exchange_rate: cross ? 1 / rate! : null,
    });
    return { out, in: inn, transfer_id };
  });
}

export function accountBalanceMinor(db: SqlDriver, accountId: string, opts: { includePending?: boolean; upTo?: string; includeFuture?: boolean; now?: string } = {}): number {
  const conds = ["account_id=?", "deleted=0"];
  const params: SqlParam[] = [accountId];
  if (!opts.includePending) conds.push("pending=0");
  if (opts.upTo) { conds.push("date<=?"); params.push(opts.upTo); }
  else if (!opts.includeFuture) { conds.push("date<=?"); params.push(opts.now ?? localNowIso()); }
  const r = db.get<{ s: number | null }>(`SELECT SUM(amount_minor) AS s FROM transactions WHERE ${conds.join(" AND ")}`, params);
  const opening = db.get<{ o: number }>(`SELECT opening_balance_minor AS o FROM accounts WHERE id=?`, [accountId])?.o ?? 0;
  return opening + (r?.s ?? 0);
}

export function folderIds(cats: { id: string; parent_id: string | null }[]): Set<string> {
  return new Set(cats.flatMap((c) => (c.parent_id ? [c.parent_id] : [])));
}

export function archivedCategoryIds(cats: { id: string; parent_id: string | null; archived: 0 | 1 }[]): Set<string> {
  const out = new Set(cats.filter((c) => c.archived).map((c) => c.id));
  for (let changed = true; changed;) {
    changed = false;
    for (const c of cats) if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) { out.add(c.id); changed = true; }
  }
  return out;
}

export function pickableCategories<T extends { id: string; parent_id: string | null; archived: 0 | 1 }>(cats: T[]): T[] {
  const gone = archivedCategoryIds(cats);
  return cats.filter((c) => !gone.has(c.id));
}

export interface CategorySpend { category_id: string | null; currency: string; spent_minor: number }

export function categorySpend(db: SqlDriver, fromIso: string, toIso: string, accountIds?: string[], o: { exceptTags?: string[]; exceptDebts?: boolean } = {}): CategorySpend[] {
  const scope = (accountIds?.length ? ` AND t.account_id IN (${accountIds.map(() => "?").join(",")})` : "") + (o.exceptDebts ? " AND (t.debt_id IS NULL OR t.category_id IS NOT NULL)" : "");
  const except = (o.exceptTags ?? []).map(() => " AND (t.recurring_id IS NOT NULL OR t.tag_ids NOT LIKE ?)").join("");
  return db.all<Row>(
    `SELECT t.category_id, a.currency, SUM(t.amount_minor) AS spent_minor
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND t.date>=? AND t.date<? AND t.amount_minor<0${scope}${except}
     GROUP BY t.category_id, a.currency`,
    [fromIso, toIso, ...(accountIds?.length ? accountIds : []), ...(o.exceptTags ?? []).map((x) => `%"${x}"%`)],
  ) as unknown as CategorySpend[];
}

export interface RecurringSpend { recurring_id: string; currency: string; spent_minor: number; n: number }

export function recurringSpend(db: SqlDriver, fromIso: string, toIso: string, accountIds?: string[]): RecurringSpend[] {
  const scope = accountIds?.length ? ` AND t.account_id IN (${accountIds.map(() => "?").join(",")})` : "";
  return db.all<Row>(
    `SELECT t.recurring_id, a.currency, SUM(t.amount_minor) AS spent_minor, COUNT(*) AS n
     FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.transfer_id IS NULL AND t.person_id IS NULL AND t.recurring_id IS NOT NULL AND t.date>=? AND t.date<?${scope}
     GROUP BY t.recurring_id, a.currency`,
    [fromIso, toIso, ...(accountIds?.length ? accountIds : [])],
  ) as unknown as RecurringSpend[];
}

export interface TagSpend { category_id: string | null; currency: string; spent_minor: number }

export function tagSpend(db: SqlDriver, tagId: string, o: { fromIso?: string; toIso?: string; accountIds?: string[]; exceptTags?: string[]; oneOff?: boolean } = {}): TagSpend[] {
  const conds = ["t.deleted=0", "t.transfer_id IS NULL", "t.person_id IS NULL", "t.amount_minor<0", "t.tag_ids LIKE ?"];
  const params: SqlParam[] = [`%"${tagId}"%`];
  for (const x of o.exceptTags ?? []) { if (x === tagId) continue; conds.push("(t.recurring_id IS NOT NULL OR t.tag_ids NOT LIKE ?)"); params.push(`%"${x}"%`); }
  if (o.oneOff) conds.push("t.recurring_id IS NULL");
  if (o.fromIso) { conds.push("t.date>=?"); params.push(o.fromIso); }
  if (o.toIso) { conds.push("t.date<?"); params.push(o.toIso); }
  if (o.accountIds?.length) { conds.push(`t.account_id IN (${o.accountIds.map(() => "?").join(",")})`); params.push(...o.accountIds); }
  return db.all<Row>(
    `SELECT t.category_id, a.currency, SUM(t.amount_minor) AS spent_minor
     FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE ${conds.join(" AND ")}
     GROUP BY t.category_id, a.currency`, params) as unknown as TagSpend[];
}

export function localNowIso(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset(); const sign = off >= 0 ? "+" : "-"; const a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function tagIdsOf(t: { tag_ids: string }): string[] {
  return jsonIds(t.tag_ids);
}

export function jsonIds(raw: string | null | undefined): string[] {
  try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}

export function tagsForCategory(db: SqlDriver, categoryId: string | null): Tag[] {
  const tags = listRows(db, "tags", "deleted=0 AND archived=0", [], "name");
  if (!categoryId) return tags;
  const cat = getRow(db, "categories", categoryId);
  const scope = new Set([categoryId, cat?.parent_id ?? ""]);
  return tags.filter((t) => { const ids = jsonIds(t.category_ids); return ids.length === 0 || ids.some((id) => scope.has(id)); });
}

export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371000, toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

export interface PlaceSuggestion { category_id: string; count: number; place: string | null }

export function getHome(db: SqlDriver): { lat: number; lon: number; place: string | null } | null {
  const lat = Number(getMeta(db, "home_lat")), lon = Number(getMeta(db, "home_lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || getMeta(db, "home_lat") === null) return null;
  return { lat, lon, place: getMeta(db, "home_place") };
}
export function setHome(db: SqlDriver, home: { lat: number; lon: number; place: string | null } | null): void {
  if (!home) { db.run(`DELETE FROM meta WHERE key IN ('home_lat','home_lon','home_place')`); return; }
  setMeta(db, "home_lat", String(home.lat)); setMeta(db, "home_lon", String(home.lon));
  if (home.place) setMeta(db, "home_place", home.place); else db.run(`DELETE FROM meta WHERE key='home_place'`);
}

export function getLocationIgnore(db: SqlDriver): string[] { return jsonIds(getMeta(db, "location_ignore")); }
export function getLocationAllow(db: SqlDriver): string[] { return jsonIds(getMeta(db, "location_allow")); }
function writeIds(db: SqlDriver, key: string, ids: Iterable<string>): void {
  const list = [...new Set(ids)];
  if (list.length) setMeta(db, key, JSON.stringify(list)); else db.run(`DELETE FROM meta WHERE key=?`, [key]);
}
export function setLocationIgnore(db: SqlDriver, ids: string[]): void { writeIds(db, "location_ignore", ids); }

type IgnoreCat = { id: string; parent_id: string | null; type?: string | null; preset?: string | null };

function namedIgnored(db: SqlDriver, cats: IgnoreCat[]): Set<string> {
  const out = new Set(getLocationIgnore(db));
  for (let changed = out.size > 0; changed;) {
    changed = false;
    for (const c of cats) if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) { out.add(c.id); changed = true; }
  }
  return out;
}

export function locationIgnoredIds(db: SqlDriver, cats: IgnoreCat[] = listRows(db, "categories", "deleted=0")): Set<string> {
  const out = namedIgnored(db, cats);
  for (const c of cats) if (isPlaceless(c)) out.add(c.id);
  for (const id of getLocationAllow(db)) out.delete(id);
  return out;
}

export function setLocationSuggest(db: SqlDriver, categoryId: string, on: boolean): void {
  const cats = listRows(db, "categories", "deleted=0");
  const ignore = new Set(getLocationIgnore(db)), allow = new Set(getLocationAllow(db));
  ignore.delete(categoryId); allow.delete(categoryId);
  const c = cats.find((x) => x.id === categoryId);
  const outByDefault = !!c && (isPlaceless(c) || (!!c.parent_id && ignore.has(c.parent_id)));
  if (on && outByDefault) allow.add(categoryId);
  if (!on && !outByDefault) ignore.add(categoryId);
  writeIds(db, "location_ignore", ignore); writeIds(db, "location_allow", allow);
}

export function setLocationIgnoreChoice(db: SqlDriver, chosen: string[]): void {
  const cats = listRows(db, "categories", "deleted=0");
  writeIds(db, "location_ignore", chosen);
  const covered = namedIgnored(db, cats);
  writeIds(db, "location_allow", cats.filter((c) => isPlaceless(c) && !covered.has(c.id)).map((c) => c.id));
}

export const HOME_RADIUS_M = 50;

export const NEAR_RADIUS_M = 80;

export const SAME_PLACE_RADIUS_M = 2000;

export function placeKey(place: string): string {
  return place.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0142/g, "l")
    .toLowerCase().replace(/[^a-z0-9\u0400-\u04ff]+/g, " ").trim();
}

export function suggestCategoryAt(db: SqlDriver, at: { lat: number; lon: number; place?: string | null }, radiusM = NEAR_RADIUS_M): (PlaceSuggestion & { by: "place" | "near" }) | null {
  const home = getHome(db);
  if (home && distanceMeters(at.lat, at.lon, home.lat, home.lon) <= HOME_RADIUS_M) return null;
  const key = at.place ? placeKey(at.place) : "";
  if (key) {
    const named = pickNearby(db, at.lat, at.lon, SAME_PLACE_RADIUS_M, (r) => !!r.place && placeKey(r.place) === key);
    if (named) return { ...named, by: "place" };
  }
  const near = pickNearby(db, at.lat, at.lon, radiusM, () => true);
  return near ? { ...near, by: "near" } : null;
}

function pickNearby(db: SqlDriver, lat: number, lon: number, radiusM: number, keep: (r: { place: string | null }) => boolean): PlaceSuggestion | null {
  const cats = listRows(db, "categories", "deleted=0");
  const gone = archivedCategoryIds(cats);
  const ignored = locationIgnoredIds(db, cats);
  const dLat = radiusM / 111_000, dLon = radiusM / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const rows = db.all<{ category_id: string; lat: number; lon: number; place: string | null }>(
    `SELECT category_id, lat, lon, place FROM transactions WHERE deleted=0 AND transfer_id IS NULL AND category_id IS NOT NULL
     AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY date DESC LIMIT 200`,
    [lat - dLat, lat + dLat, lon - dLon, lon + dLon]);
  const counts = new Map<string, PlaceSuggestion>();
  for (const r of rows) {
    if (distanceMeters(lat, lon, r.lat, r.lon) > radiusM || !keep(r) || gone.has(r.category_id) || ignored.has(r.category_id)) continue;
    const e = counts.get(r.category_id) ?? { category_id: r.category_id, count: 0, place: null };
    e.count++; e.place ??= r.place; counts.set(r.category_id, e);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
}

export function suggestCategoryNear(db: SqlDriver, lat: number, lon: number, radiusM = NEAR_RADIUS_M): PlaceSuggestion | null {
  const home = getHome(db);
  if (home && distanceMeters(lat, lon, home.lat, home.lon) <= HOME_RADIUS_M) return null;
  const dLat = radiusM / 111_000, dLon = radiusM / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const rows = db.all<{ category_id: string; lat: number; lon: number; place: string | null }>(
    `SELECT category_id, lat, lon, place FROM transactions WHERE deleted=0 AND transfer_id IS NULL AND category_id IS NOT NULL
     AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY date DESC LIMIT 200`,
    [lat - dLat, lat + dLat, lon - dLon, lon + dLon]);
  const counts = new Map<string, PlaceSuggestion>();
  for (const r of rows) {
    if (distanceMeters(lat, lon, r.lat, r.lon) > radiusM) continue;
    const e = counts.get(r.category_id) ?? { category_id: r.category_id, count: 0, place: null };
    e.count++; e.place ??= r.place; counts.set(r.category_id, e);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
}

export function convertCategoryToTag(db: SqlDriver, categoryId: string, o: { moveTo: string | null; name?: string }): Tag {
  const cat = getRow(db, "categories", categoryId);
  if (!cat) throw new Error("Category not found");
  if (folderIds(listRows(db, "categories", "deleted=0")).has(categoryId)) throw new Error("A folder cannot become a tag while it has categories inside it");
  if (o.moveTo === categoryId) throw new Error("A category cannot be moved into itself");
  return db.transaction(() => {
    const tag = createTag(db, { name: o.name ?? cat.name, color: cat.color, category_ids: o.moveTo ? JSON.stringify([o.moveTo]) : "[]" });
    const withTag = (ids: string[]) => JSON.stringify(ids.includes(tag.id) ? ids : [...ids, tag.id]);
    for (const t of listRows(db, "transactions", "deleted=0 AND category_id=?", [categoryId])) {
      save(db, "transactions", { ...t, category_id: o.moveTo, tag_ids: withTag(tagIdsOf(t)) });
    }
    for (const r of listRows(db, "recurring_rules", "deleted=0 AND category_id=?", [categoryId])) {
      save(db, "recurring_rules", { ...r, category_id: o.moveTo, tag_ids: withTag(jsonIds(r.tag_ids)) });
    }
    for (const b of listRows(db, "budgets", "deleted=0")) {
      const ids = budgetCategoryIds(b);
      if (!ids.includes(categoryId)) continue;
      const rest = ids.filter((id) => id !== categoryId);
      if (!rest.length) save(db, "budgets", scopedBudget({ ...b, category_ids: "[]", category_id: null, tag_id: b.tag_id ?? tag.id }));
      else save(db, "budgets", scopedBudget({ ...b, category_ids: JSON.stringify(rest) }));
    }
    for (const i of listRows(db, "insights", "deleted=0")) {
      const params = parseParams(i.params);
      const ids = Array.isArray(params.category_ids) ? (params.category_ids as string[]) : [];
      if (!ids.includes(categoryId)) continue;
      const rest = ids.filter((id) => id !== categoryId);
      if (rest.length) save(db, "insights", { ...i, params: JSON.stringify({ ...params, category_ids: rest }) });
      else remove(db, "insights", i.id);
    }
    for (const t of listRows(db, "tags", "deleted=0")) {
      const ids = jsonIds(t.category_ids);
      if (!ids.includes(categoryId)) continue;
      const rest = ids.filter((id) => id !== categoryId);
      const moved = o.moveTo && !rest.includes(o.moveTo) ? [...rest, o.moveTo] : rest;
      save(db, "tags", { ...t, category_ids: JSON.stringify(moved) });
    }
    remove(db, "categories", categoryId);
    return tag;
  });
}

function parseParams(params: string): Record<string, unknown> {
  try {
    const p: unknown = JSON.parse(params);
    return p && typeof p === "object" ? (p as Record<string, unknown>) : {};
  } catch { return {}; }
}

export function convertTagToCategory(db: SqlDriver, tagId: string, o: { parent_id: string | null; kind?: "expense" | "income"; replaceCategory?: boolean }): Category {
  const tag = getRow(db, "tags", tagId);
  if (!tag) throw new Error("Tag not found");
  return db.transaction(() => {
    const cat = createCategory(db, { name: tag.name, parent_id: o.parent_id, kind: o.kind ?? "expense", color: tag.color });
    const needle = `%"${tagId}"%`;
    for (const t of listRows(db, "transactions", "deleted=0 AND tag_ids LIKE ?", [needle])) {
      const ids = tagIdsOf(t).filter((id) => id !== tagId);
      save(db, "transactions", { ...t, tag_ids: JSON.stringify(ids), category_id: o.replaceCategory === false && t.category_id ? t.category_id : cat.id });
    }
    for (const r of listRows(db, "recurring_rules", "deleted=0 AND tag_ids LIKE ?", [needle])) {
      const ids = jsonIds(r.tag_ids).filter((id) => id !== tagId);
      save(db, "recurring_rules", { ...r, tag_ids: JSON.stringify(ids), category_id: o.replaceCategory === false && r.category_id ? r.category_id : cat.id });
    }
    remove(db, "tags", tagId);
    return cat;
  });
}
