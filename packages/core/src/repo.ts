import type { SqlDriver, SqlParam, Row } from "./db";
import { nowMs } from "./db";
import { newId } from "./ids";
import { getMeta, setMeta } from "./schema";
import { DEFAULT_ACCOUNT_GROUP, DEFAULT_DEBT_NOTIFY_TIME } from "./models";
import type { Account, Budget, Category, Debt, Insight, Person, RecurringRule, RowByTable, Synced, SyncedTable, Tag, Transaction } from "./models";
import { SYNCED_TABLES } from "./models";
import { isPlaceless } from "./categoryTypes";

/** Column lists per table, excluding the shared sync columns. Order matters for upsert SQL. */
export const TABLE_COLUMNS: Record<SyncedTable, string[]> = {
  accounts: ["name", "currency", "type", "group_name", "icon", "color", "sort", "archived", "include_in_net_worth", "opening_balance_minor", "numbers", "deposit"],
  categories: ["name", "parent_id", "icon", "color", "sort", "kind", "description", "archived", "importance", "preset", "type", "names"],
  tags: ["name", "color", "category_ids", "archived"],
  transactions: ["account_id", "date", "amount_minor", "category_id", "payee", "notes", "tag_ids", "pending", "transfer_id",
    "entered_amount_minor", "entered_currency", "exchange_rate", "recurring_id", "lat", "lon", "place", "photo", "source", "refunded_minor", "bank_ref", "debt_id", "bank_note", "person_id", "share_of", "items", "to_split", "split_draft"],
  recurring_rules: ["account_id", "amount_minor", "category_id", "payee", "notes", "tag_ids", "frequency", "interval",
    "start_date", "end_date", "next_date", "notify", "notify_days_before", "auto_post", "active", "time_of_day", "wait_days", "match_payee", "icon"],
  budgets: ["category_id", "category_ids", "currency", "amount_minor", "period", "starts", "start_day", "account_id", "tag_id", "ends", "ended", "name", "sort", "in_planned", "outside_ids", "kind", "people"],
  insights: ["kind", "params", "sort"],
  debts: ["person", "direction", "amount_minor", "currency", "account_id", "opened_date", "due_date", "notes", "settled_date", "notify", "notify_time", "transaction_id", "person_id"],
  people: ["name", "contact_id", "color", "sort", "archived", "group_id"],
};

export function isSyncedTable(t: string): t is SyncedTable {
  return (SYNCED_TABLES as readonly string[]).includes(t);
}

/**
 * Raw upsert used by both local writes and backup import. Does NOT touch
 * the outbox or updated_at; callers decide that.
 */
export function upsertRaw<T extends SyncedTable>(db: SqlDriver, table: T, row: RowByTable[T]): void {
  const r = row as unknown as Record<string, SqlParam | undefined>;
  // Columns absent from the incoming row (older peer, newer schema) are left to their DEFAULTs.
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

/** Local write: stamps updated_at, upserts, and records the row as changed. */
export function save<T extends SyncedTable>(db: SqlDriver, table: T, input: Omit<RowByTable[T], keyof Synced> & Partial<Synced>): RowByTable[T] {
  const row = { ...input, id: input.id ?? newId(), updated_at: nowMs(), deleted: input.deleted ?? 0 } as RowByTable[T];
  db.transaction(() => {
    upsertRaw(db, table, row);
    db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)`, [table, row.id]);
  });
  return row;
}

/** Soft delete (tombstone) so the deletion propagates through a backup merge. */
export function remove(db: SqlDriver, table: SyncedTable, id: string): void {
  db.transaction(() => {
    db.run(`UPDATE ${table} SET deleted=1, updated_at=? WHERE id=?`, [nowMs(), id]);
    db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)`, [table, id]);
  });
}

/**
 * Delete every record. With `everywhere` the rows become tombstones, so the deletion travels the
 * next time a backup merges elsewhere; otherwise they are dropped outright together with the
 * change-tracking tables, leaving this database as if freshly installed.
 * Preferences stay, except the ones that point at accounts.
 */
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

// ---- Convenience creators with defaults --------------------------------------------------------

export function createAccount(db: SqlDriver, a: Partial<Account> & Pick<Account, "name" | "currency">): Account {
  return save(db, "accounts", {
    type: "bank", icon: null, color: null, sort: 0, archived: 0, include_in_net_worth: 1, opening_balance_minor: 0, numbers: "[]", ...a,
    // An account with no group is a stray everywhere it is listed, so an empty one (a CSV import
    // without a Budget Book column, a sheet the user never opened the group picker in) lands here.
    group_name: a.group_name?.trim() || DEFAULT_ACCOUNT_GROUP,
  } as Account);
}

export function createCategory(db: SqlDriver, c: Partial<Category> & Pick<Category, "name">): Category {
  // A new category goes at the end of the custom order (categoryOrder.ts), not in front of everything.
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
    source: null, refunded_minor: 0, bank_ref: null, debt_id: null, bank_note: null, person_id: null, share_of: null, items: null, to_split: 0, ...t,
  } as Transaction);
}

/**
 * Does a live transaction still point at this photo file? A split gives every part the same photo
 * — one receipt, photographed once — so the file outlives any single row and may only be deleted
 * when the last row referencing it goes (`except` is the row being deleted or cleared right now).
 */
export function photoInUse(db: SqlDriver, name: string, except?: string): boolean {
  const row = db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions WHERE photo=? AND deleted=0 AND id<>?`, [name, except ?? ""]);
  return !!row?.n;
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

/**
 * The categories (or folders) a budget counts; empty means everything. The set lives in
 * `category_ids`, but a budget written before a budget could have more than one — or restored from
 * a backup of that time — carries its single category in `category_id` instead, so both are read.
 */
export function budgetCategoryIds(b: { category_id: string | null; category_ids?: string | null }): string[] {
  const ids = jsonIds(b.category_ids ?? null);
  return ids.length ? ids : b.category_id ? [b.category_id] : [];
}

/** Keeps `category_id` in step with the set, so one budget never says two different things. Call before every save. */
export function scopedBudget<T extends { category_id: string | null; category_ids?: string | null }>(b: T): T {
  const ids = budgetCategoryIds(b);
  return { ...b, category_ids: JSON.stringify(ids), category_id: ids[0] ?? null };
}

/**
 * Does spending in category `cid` count towards a budget scoped to `ids`? An empty scope counts
 * everything; a folder in the scope counts every category inside it (DATA.md rule 5's deliberate
 * exception), and spending with no category at all counts only for an overall budget or one that
 * asked for "none".
 */
export function inBudgetScope(ids: string[], cats: Map<string, { parent_id: string | null }>, cid: string | null): boolean {
  if (!ids.length) return true;
  if (cid === null) return ids.includes("none");   // the picker's "Uncategorized", as in lib/filters
  return ids.includes(cid) || ids.includes(cats.get(cid)?.parent_id ?? "");
}

export function createInsight(db: SqlDriver, i: Partial<Insight> & Pick<Insight, "kind">): Insight {
  return save(db, "insights", { params: "{}", sort: 0, ...i } as Insight);
}

/** A friend, at the end of the custom order. */
export function createPerson(db: SqlDriver, p: Partial<Person> & Pick<Person, "name">): Person {
  const sort = p.sort ?? (db.get<{ n: number | null }>(`SELECT MAX(sort) AS n FROM people`)?.n ?? -1) + 1;
  return save(db, "people", { contact_id: null, color: null, archived: 0, ...p, name: p.name.trim(), sort } as Person);
}

export function createDebt(db: SqlDriver, d: Partial<Debt> & Pick<Debt, "person" | "amount_minor" | "currency" | "opened_date">): Debt {
  return save(db, "debts", { direction: "owed_to_me", account_id: null, due_date: null, notes: null, settled_date: null, notify: 1, notify_time: DEFAULT_DEBT_NOTIFY_TIME, transaction_id: null, ...d } as Debt);
}

/**
 * Create both legs of a transfer atomically. `fromAmountMinor` is positive, in the
 * source account currency; `toAmountMinor` in the destination currency.
 *
 * `keep` turns an existing expense or income into a transfer: that row becomes the leg on its own
 * account — `out` for money that left it, `in` for money that arrived — and keeps its id, payee,
 * place and photo (DATA.md rules 1 and 4), so whatever pointed at it still does. Only the other
 * leg is new. Returns booked against it are dropped: a transfer has nobody to hand money back.
 */
export function createTransfer(db: SqlDriver, p: {
  from_account_id: string; to_account_id: string; date: string;
  from_amount_minor: number; to_amount_minor: number;
  from_currency: string; to_currency: string;
  category_id?: string | null; tag_ids?: string; notes?: string | null; pending?: 0 | 1;
  keep?: { row: Transaction; leg: "out" | "in" };
}): { out: Transaction; in: Transaction; transfer_id: string } {
  const transfer_id = newId();
  const cross = p.from_currency !== p.to_currency;
  // rate = destination units per 1 source unit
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

// ---- Queries -----------------------------------------------------------------------------------

/** Balance as of now. Future-dated (planned) transactions are excluded unless `includeFuture` is set. */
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

/**
 * Which of these categories are folders: the ones another (live) category names as its parent.
 *
 * A folder groups the list, it is not a place to file money, so nothing may be assigned to one —
 * the pickers, the intents and the receipt reader all filter through this. Being a folder is
 * therefore about having categories inside, not about sitting at the top level: a top-level
 * category with nothing in it is an ordinary category and stays pickable, so a database whose
 * categories are all flat is never left with nothing to choose.
 */
export function folderIds(cats: { id: string; parent_id: string | null }[]): Set<string> {
  return new Set(cats.flatMap((c) => (c.parent_id ? [c.parent_id] : [])));
}

/**
 * Which of these categories may no longer be filed into: the archived ones, and everything inside an
 * archived folder. Archiving a folder retires what is in it — a category you cannot reach through
 * the list is not one you can pick — so the two are one question and every caller asks it this way
 * rather than testing `archived` and forgetting the folder.
 *
 * Everything already filed under them stays exactly as it is: this answers "what may I choose now",
 * never "what counts".
 */
export function archivedCategoryIds(cats: { id: string; parent_id: string | null; archived: 0 | 1 }[]): Set<string> {
  const out = new Set(cats.filter((c) => c.archived).map((c) => c.id));
  // One pass down is enough today (a folder holds categories, not folders); the loop costs nothing
  // and means a deeper tree would not quietly leak a pickable category.
  for (let changed = true; changed;) {
    changed = false;
    for (const c of cats) if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) { out.add(c.id); changed = true; }
  }
  return out;
}

/** The categories that may be filed into right now: live, not archived, not inside an archived folder. */
export function pickableCategories<T extends { id: string; parent_id: string | null; archived: 0 | 1 }>(cats: T[]): T[] {
  const gone = archivedCategoryIds(cats);
  return cats.filter((c) => !gone.has(c.id));
}

export interface CategorySpend { category_id: string | null; currency: string; spent_minor: number }

/**
 * Spend per category per currency between two ISO dates (inclusive start, exclusive end). Transfers
 * excluded; optionally limited to some accounts, and optionally leaving out whatever carries one of
 * `exceptTags` — the trip tags, when the question is what the ordinary month cost (trips.ts).
 */
export function categorySpend(db: SqlDriver, fromIso: string, toIso: string, accountIds?: string[], o: { exceptTags?: string[]; exceptDebts?: boolean } = {}): CategorySpend[] {
  const scope = (accountIds?.length ? ` AND t.account_id IN (${accountIds.map(() => "?").join(",")})` : "") + (o.exceptDebts ? " AND t.debt_id IS NULL" : "");
  // A recurring payment carrying a trip tag is still the month's: the trip never counts it (`tripStats`).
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

/**
 * What the recurring rules actually cost over a window, per rule and currency. Only rows a rule
 * posted (`recurring_id`) count, so a payment you logged by hand does not show up here twice.
 * Transfers are excluded like everywhere else; income keeps its sign so a salary rule nets off.
 */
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

/**
 * Expenses carrying a tag, per category and currency. Transfers excluded; optionally limited to
 * some accounts and to a date window (inclusive start, exclusive end). Without dates: all time.
 * `exceptTags` leaves out rows that also carry one of those (never the asked-about tag itself), and
 * `oneOff` leaves out what a recurring rule posted or claimed — both for trips (trips.ts).
 */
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

/** Local-time ISO with offset, comparable with stored transaction dates. */
export function localNowIso(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset(); const sign = off >= 0 ? "+" : "-"; const a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function tagIdsOf(t: { tag_ids: string }): string[] {
  return jsonIds(t.tag_ids);
}

/** Parse a JSON array-of-strings column defensively. */
export function jsonIds(raw: string | null | undefined): string[] {
  try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}

/**
 * Tags that make sense for a category: unrestricted tags plus the ones assigned to the
 * category or its folder. Tags for other categories are left out. With no category, every tag.
 */
export function tagsForCategory(db: SqlDriver, categoryId: string | null): Tag[] {
  const tags = listRows(db, "tags", "deleted=0 AND archived=0", [], "name");
  if (!categoryId) return tags;
  const cat = getRow(db, "categories", categoryId);
  const scope = new Set([categoryId, cat?.parent_id ?? ""]);
  return tags.filter((t) => { const ids = jsonIds(t.category_ids); return ids.length === 0 || ids.some((id) => scope.has(id)); });
}

/** Rough great-circle distance in metres; good enough for "same shop". */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371000, toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

export interface PlaceSuggestion { category_id: string; count: number; place: string | null }

/** The user's home (Settings → Remember location → Home): no category is suggested within `HOME_RADIUS_M` of it. */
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

/**
 * Categories whose payments say nothing about the place they were paid at (Settings → Location →
 * Never suggest, and each category's own "Suggest by location"). Parking, a taxi, a ticket: paid in
 * the car park beside the supermarket, and after one of them every coffee bought there was offered
 * as Parking. Rows filed under one are left out of the location history altogether — still there,
 * still counted, only never evidence of what "here" is.
 *
 * Three inputs. A category whose every type is placeless (`PLACELESS_TYPES`, categoryTypes.ts) is out
 * by default, so a new "Parking" needs no setting at all. Meta `location_ignore` (JSON ids) adds
 * more — a folder there stands for every category inside it, later ones included. Meta
 * `location_allow` (JSON ids) lets one back in, default or not. Both travel with backups.
 */
export function getLocationIgnore(db: SqlDriver): string[] { return jsonIds(getMeta(db, "location_ignore")); }
export function getLocationAllow(db: SqlDriver): string[] { return jsonIds(getMeta(db, "location_allow")); }
function writeIds(db: SqlDriver, key: string, ids: Iterable<string>): void {
  const list = [...new Set(ids)];
  if (list.length) setMeta(db, key, JSON.stringify(list)); else db.run(`DELETE FROM meta WHERE key=?`, [key]);
}
export function setLocationIgnore(db: SqlDriver, ids: string[]): void { writeIds(db, "location_ignore", ids); }

type IgnoreCat = { id: string; parent_id: string | null; type?: string | null; preset?: string | null };

/** The ids `location_ignore` names, each folder opened up into the categories inside it. */
function namedIgnored(db: SqlDriver, cats: IgnoreCat[]): Set<string> {
  const out = new Set(getLocationIgnore(db));
  for (let changed = out.size > 0; changed;) {
    changed = false;
    for (const c of cats) if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) { out.add(c.id); changed = true; }
  }
  return out;
}

/** Every category left out of location suggestions right now (see above). */
export function locationIgnoredIds(db: SqlDriver, cats: IgnoreCat[] = listRows(db, "categories", "deleted=0")): Set<string> {
  const out = namedIgnored(db, cats);
  for (const c of cats) if (isPlaceless(c)) out.add(c.id);
  for (const id of getLocationAllow(db)) out.delete(id);
  return out;
}

/** One category in or out of location suggestions, writing only the exception to its default. */
export function setLocationSuggest(db: SqlDriver, categoryId: string, on: boolean): void {
  const cats = listRows(db, "categories", "deleted=0");
  const ignore = new Set(getLocationIgnore(db)), allow = new Set(getLocationAllow(db));
  ignore.delete(categoryId); allow.delete(categoryId);
  const c = cats.find((x) => x.id === categoryId);
  // Out without a word from this category: all its types are placeless, or its folder is on the list.
  const outByDefault = !!c && (isPlaceless(c) || (!!c.parent_id && ignore.has(c.parent_id)));
  if (on && outByDefault) allow.add(categoryId);
  if (!on && !outByDefault) ignore.add(categoryId);
  writeIds(db, "location_ignore", ignore); writeIds(db, "location_allow", allow);
}

/**
 * The Never suggest list as a whole, from the multi-picker: what is ticked is out (a fully ticked
 * folder arrives as the folder, and keeps meaning "and whatever is added to it"), and a category out
 * by default that was unticked is let back in.
 */
export function setLocationIgnoreChoice(db: SqlDriver, chosen: string[]): void {
  const cats = listRows(db, "categories", "deleted=0");
  writeIds(db, "location_ignore", chosen);
  const covered = namedIgnored(db, cats);
  writeIds(db, "location_allow", cats.filter((c) => isPlaceless(c) && !covered.has(c.id)).map((c) => c.id));
}

/**
 * Most common category among earlier transactions logged within `radiusM` of a point.
 * Cheap: a bounding-box query on the indexed columns, then an exact distance check.
 */
/** No category is suggested this close to home (anything gets bought there). */
export const HOME_RADIUS_M = 50;

/**
 * How close counts as "here" when there is only a coordinate to go on.
 *
 * It used to be 150 m, which on a high street is four other shops and a petrol station: the
 * suggestion was as likely to be the neighbour's category as this one's. 80 m is roughly a phone
 * fix's own error, so it means "this building, give or take" — and when the place has a name, the
 * name is matched first and the radius never comes into it.
 */
export const NEAR_RADIUS_M = 80;

/**
 * How far away a row with the same place name may be and still be believed. Names repeat — every
 * town has a Main Street 5, and half of Poland has a Żabka — so the name alone would hand a trip
 * abroad the categories of home. Two kilometres is "the same shop, however badly the fix landed",
 * not "the same chain".
 */
export const SAME_PLACE_RADIUS_M = 2000;

/** A place name reduced to what should count as the same place: case, accents and punctuation off. */
export function placeKey(place: string): string {
  return place.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0142/g, "l")
    .toLowerCase().replace(/[^a-z0-9\u0400-\u04ff]+/g, " ").trim();
}

/**
 * The category to offer for where you are standing.
 *
 * Two questions, asked in that order. **Have I filed anything at this place before** — matched on
 * the name the geocoder gives it, which is the shop's own name when it has one, so "Biedronka" is
 * the same Biedronka however the fix wandered. Only then **what do I usually file around here**,
 * the old coordinate search, which is all there is offline, on a row logged before place names
 * were kept, or in the middle of a market with no name to match.
 *
 * Ties go to the most recent: the rows arrive newest first and the count is a stable maximum, so
 * "the one I have used most here, and of those the one I used last" falls out without a second sort.
 */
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

/**
 * Rows within `radiusM` that `keep` accepts, reduced to the most-used category. An archived category
 * is skipped rather than being the answer: it is where this shop *used* to be filed, and suggesting
 * it would put a new entry somewhere the picker will not even offer.
 */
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

/** The coordinate half of `suggestCategoryAt`, kept for the callers that have no name to offer. */
export function suggestCategoryNear(db: SqlDriver, lat: number, lon: number, radiusM = NEAR_RADIUS_M): PlaceSuggestion | null {
  // At home anything gets bought, so no category is suggested there (meta `home_lat`/`home_lon`, set in Settings).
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

/**
 * Turn a category into a tag — the mirror of `convertTagToCategory`, for a category that turned out
 * to be a property of a purchase rather than a kind of it ("Lidl" under Food, not a category of its
 * own).
 *
 * Every transaction and rule filed under it gets the new tag and is re-filed under `moveTo` — the
 * parent folder, usually, which stops being a folder and becomes an ordinary category as soon as
 * its last child leaves (rule 5) — or under nothing, if that is the answer given. The category is
 * then deleted, and every id pointing at it is repaired in the same transaction:
 *
 * * a **budget** scoped to it alone becomes a budget on the new tag, which is the same intent
 *   expressed the only other way the schema has. It must not simply lose the id: an empty scope
 *   means *everything* (rule 5), so a 300 zł grocery budget would silently become a 300 zł budget
 *   for the whole month. One scoped to several categories just drops this one.
 * * an **insight** narrows the same way, and one left with nothing to point at is deleted rather
 *   than widened to everything for the same reason.
 * * a **tag** offered only for this category follows the transactions to `moveTo`, or — with
 *   nowhere to follow to — loses the restriction and is offered everywhere, which is the only
 *   remaining meaning of an empty list.
 *
 * A folder is refused: converting it would leave its categories parentless, and the caller is
 * expected to say so rather than have the shape of the tree changed behind the question.
 */
/** `name`: what the tag is called — the category's name as shown (a ready-made one translated, rule 16); defaults to the stored name. */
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
      // Alone in its scope: the budget was about this spending, and the tag is now what carries it.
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

/** An insight's params, or an empty object when the row holds something unreadable. */
function parseParams(params: string): Record<string, unknown> {
  try {
    const p: unknown = JSON.parse(params);
    return p && typeof p === "object" ? (p as Record<string, unknown>) : {};
  } catch { return {}; }
}

/**
 * Turn a tag into a category: every transaction (and rule) carrying the tag gets the new
 * category and loses the tag; the tag is deleted. Returns the new category.
 */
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
