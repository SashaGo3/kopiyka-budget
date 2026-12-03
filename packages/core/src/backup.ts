/**
 * Full data export: every table with every field (icons, colours, recurring rules,
 * budgets, tags, settings). JSON so nothing is lost in translation, and it can be
 * imported back (newer rows win).
 *
 * The rules this file enforces — the id is the identity, merge never deletes, replace does, rates
 * and tombstones are not litter to be tidied away — are written out in DATA.md at the repo root.
 * Read it before changing anything here.
 */
import type { SqlDriver } from "./db";
import { nowMs } from "./db";
import type { RowByTable, Synced, SyncedTable } from "./models";
import { DEFAULT_DEBT_NOTIFY_TIME, SYNCED_TABLES } from "./models";
import { getMeta, setMeta } from "./schema";
import { presetBackfillSql } from "./presetData";
import { KopiykaError } from "./errors";
import { getRow, listRows, upsertRaw } from "./repo";

export const BACKUP_FORMAT = "kopiyka-backup";
export const BACKUP_VERSION = 1;
/**
 * Local preferences carried in a backup. The `meta` table also holds things that describe *this
 * install* rather than your data, and those are deliberately left out:
 *
 * - `device_id`, `last_pulled_seq` — left over from the sync protocol this app no longer has; nothing
 *   writes them anymore, but an old backup might still carry them, and restoring either onto another
 *   phone would be nonsensical, so they stay excluded.
 * - `onboarded` — whether this install has been set up, which the restore itself decides.
 * - `whats_new_seen` — which version's release notes this phone has been shown. Carrying it would
 *   tell a phone that has not been updated yet that it has already read the notes for a version it
 *   is not running.
 *
 * Anything else a preference getter reads belongs here. A key that is written but missing from this
 * list is silently lost on restore, which is how `hide_income`, `show_balance`, `backup_per_day` and
 * the home location went missing until 2026-09-12 — the list also carried `hide_balances`, a key
 * nothing had written since it was renamed. `backup.test.ts` pins the list so the next drift shows
 * up in a diff. A preference that is removed from the app comes off this list too (`handedness`,
 * 2026-09-12; `backup_per_day`, replaced by `backup_keep_days` on 2026-09-18; `language`, dropped
 * with the app's language picker on 2026-09-18 — the app is English only): an old backup still
 * carrying the key is simply ignored on import. `language` came back in 1.0.3 with a new meaning;
 * see `LANGUAGE_SINCE_SCHEMA` for why an older file's copy of it is still ignored. `theme` (an id from
 * `THEME_IDS`, themes.ts) joined on 2026-10-02; an unknown id reads as the default.
 */
export const BACKUP_META_KEYS = [
  "period_start_day", "base_currency", "recurring_notify_days_before",
  "location_enabled", "home_lat", "home_lon", "home_place",
  "current_account", "budget_scope", "hide_income", "show_balance", "backup_keep_days",
  "shortcut_notify", "recurring_wait", "recurring_wait_days", "budgets_sections", "language", "theme", "appearance",
  "recurring_dismissed", "location_ignore", "location_allow", "category_order", "insight_hints_dismissed",
  "category_names_seen", "pending_reminder", "log_spot",
] as const;

/**
 * `language` came back in 1.0.3 (schema v18) meaning "" = follow the phone, a code = picked in
 * Settings. 1.0.1 wrote the same key with a different meaning — the phone's language at first
 * launch, stored whether or not anyone chose it — and its backups still carry it. A file that does
 * not say it was written at v18 or later (`schema`, which older builds never wrote) has its
 * `language` ignored, or restoring a 1.0.1 backup would pin the app to whatever the phone spoke then.
 */
const LANGUAGE_SINCE_SCHEMA = 18;
/** `categories.preset` exists from v18; a file from before it gets the v18 backfill on import. */
const PRESET_SINCE_SCHEMA = 18;

/**
 * One cached exchange rate. These look like a cache and are not one: `cachedRate` looks a rate up
 * *by day*, so the row for the day of a 2021 transfer is what makes that transfer still convert
 * correctly today. Some of it cannot be fetched again either — the rate source covers a fixed list of
 * currencies and only so far back, and a rate entered by hand was never fetched at all. So rates
 * travel with the backup; they are a handful of numbers per currency pair.
 */
export interface BackupRate { base: string; quote: string; day: string; rate: number; fetched_at: number; [k: string]: unknown }

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** `schema_version` of the database that wrote the file. Absent before 1.0.3. */
  schema?: number;
  exported_at: string;
  settings: Record<string, string>;
  accounts: RowByTable["accounts"][];
  categories: RowByTable["categories"][];
  tags: RowByTable["tags"][];
  transactions: RowByTable["transactions"][];
  recurring_rules: RowByTable["recurring_rules"][];
  budgets: RowByTable["budgets"][];
  insights?: RowByTable["insights"][];
  debts?: RowByTable["debts"][];
  /** From v25. A file without the key leaves the phone's people alone, even when replacing. */
  people?: RowByTable["people"][];
  rates?: BackupRate[];
}

const TOMBSTONE_AGE_MS = 30 * 24 * 60 * 60_000;

/** Drops null-valued keys; a tombstone (deleted, and old enough that its content no longer matters) shrinks to just id/updated_at/deleted. */
function compactRow<T extends Synced>(row: T, tombstoneCutoff: number): T {
  if (row.deleted === 1 && row.updated_at < tombstoneCutoff) return { id: row.id, updated_at: row.updated_at, deleted: 1 } as T;
  const out = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(row)) if (v !== null) out[k] = v;
  return out as T;
}

export function exportBackup(db: SqlDriver, opts: { includeDeleted?: boolean; now?: () => Date; compact?: boolean } = {}): Backup {
  const where = opts.includeDeleted ? "1=1" : "deleted=0";
  const settings: Record<string, string> = {};
  for (const k of BACKUP_META_KEYS) { const v = getMeta(db, k); if (v != null) settings[k] = v; }
  const now = opts.now?.() ?? new Date();
  const tombstoneCutoff = now.getTime() - TOMBSTONE_AGE_MS;
  const pick = <T extends SyncedTable>(t: T) => {
    const rows = listRows(db, t, where, [], "rowid");
    return opts.compact ? rows.map((r) => compactRow(r, tombstoneCutoff)) : rows;
  };
  return {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, schema: Number(getMeta(db, "schema_version") ?? 0) || undefined, exported_at: now.toISOString(), settings,
    accounts: pick("accounts"), categories: pick("categories"), tags: pick("tags"),
    transactions: pick("transactions"), recurring_rules: pick("recurring_rules"), budgets: pick("budgets"), insights: pick("insights"),
    debts: pick("debts"), people: pick("people"),
    rates: db.all<BackupRate>(`SELECT base, quote, day, rate, fetched_at FROM exchange_rates ORDER BY base, quote, day`),
  };
}

export function exportBackupJson(db: SqlDriver): string {
  return JSON.stringify(exportBackup(db), null, 1);
}

/**
 * Fallbacks for columns a compact export dropped: `null` for nullable columns (matches what a
 * compact export omits), a harmless placeholder for columns that are NOT NULL with no SQL default
 * (only reached by an old, content-stripped tombstone; the row stays deleted=1 either way).
 */
const ROW_DEFAULTS: Record<SyncedTable, Record<string, unknown>> = {
  accounts: { name: "", currency: "", type: "bank", group_name: "", icon: null, color: null, sort: 0, archived: 0, include_in_net_worth: 1, opening_balance_minor: 0 },
  categories: { name: "", parent_id: null, icon: null, color: null, sort: 0, kind: "expense", description: null },
  tags: { name: "", color: null, category_ids: "[]" },
  transactions: { account_id: "", date: "1970-01-01T00:00:00Z", amount_minor: 0, category_id: null, payee: null, notes: null, tag_ids: "[]",
    pending: 0, transfer_id: null, entered_amount_minor: null, entered_currency: null, exchange_rate: null, recurring_id: null,
    lat: null, lon: null, place: null, photo: null, source: null },
  recurring_rules: { account_id: "", amount_minor: 0, category_id: null, payee: null, notes: null, tag_ids: "[]", frequency: "monthly",
    interval: 1, start_date: "1970-01-01", end_date: null, next_date: "1970-01-01", notify: 1, notify_days_before: 0, auto_post: 0,
    active: 1, time_of_day: "09:00" },
  budgets: { category_id: null, category_ids: "[]", currency: "", amount_minor: 0, period: "monthly", starts: "1970-01-01", start_day: 1, account_id: null,
    tag_id: null, ends: null, ended: null },
  insights: { kind: "", params: "{}", sort: 0 },
  debts: { person: "", direction: "owed_to_me", amount_minor: 0, currency: "", account_id: null, opened_date: "1970-01-01", due_date: null, notes: null, settled_date: null, notify: 1, notify_time: DEFAULT_DEBT_NOTIFY_TIME, transaction_id: null },
  people: { name: "", contact_id: null, color: null, sort: 0, archived: 0 },
};

/** Fills in columns a compact row lacks; present values always win. */
function withDefaults<T extends SyncedTable>(table: T, row: Partial<RowByTable[T]>): RowByTable[T] {
  return { ...ROW_DEFAULTS[table], ...row } as unknown as RowByTable[T];
}

export interface BackupReport { imported: Record<SyncedTable, number>; skipped: number; settings: number; rates: number; removed: number }

/**
 * How an import treats what is already on the phone.
 *
 * - `merge` (the default, and what a routine restore does): rows are upserted when the file's copy is
 *   newer, and nothing is ever deleted. Two devices, or a phone and an old backup, converge.
 * - `replace`: the file becomes the whole truth. Its rows are written as they stand — even when the
 *   phone's copy is newer — and every row the file does not mention is deleted outright. This is the
 *   mode for an export you have restructured elsewhere, where the point is that the categories you
 *   removed actually go, instead of quietly surviving as rows the file no longer mentions.
 *
 * `replace` does not touch the exchange rates: a restructured export is about categories and tags,
 * and the rate the day of a 2021 transfer used is not something a rewrite should be able to drop.
 */
export type ImportMode = "merge" | "replace";

/** Bring a backup in. See `ImportMode` for what `merge` and `replace` each mean. */
export function importBackup(db: SqlDriver, input: string | Backup, opts: { applySettings?: boolean; mode?: ImportMode } = {}): BackupReport {
  let b: Partial<Backup>;
  try { b = (typeof input === "string" ? JSON.parse(input) : input) as Partial<Backup>; }
  catch { throw new KopiykaError("not_a_backup", "Not a Kopiyka backup (not JSON)"); }
  if (!b || b.format !== BACKUP_FORMAT || !Array.isArray(b.accounts)) throw new KopiykaError("not_a_backup", "Not a Kopiyka backup");
  const replace = opts.mode === "replace";
  const fileSchema = Number(b.schema) || 0;
  const report: BackupReport = { imported: { accounts: 0, categories: 0, tags: 0, transactions: 0, recurring_rules: 0, budgets: 0, insights: 0, debts: 0, people: 0 }, skipped: 0, settings: 0, rates: 0, removed: 0 };
  db.transaction(() => {
    for (const t of SYNCED_TABLES) {
      const keep = new Set<string>();
      for (const row of (b[t] ?? []) as RowByTable[typeof t][]) {
        if (!row?.id) { report.skipped++; continue; }
        keep.add(row.id);
        const existing = getRow(db, t, row.id);
        // Replacing, the file wins even when the phone's row is newer — that is the whole point of
        // handing back an export you have edited.
        if (!replace && existing && existing.updated_at >= row.updated_at) { report.skipped++; continue; }
        const filled = withDefaults(t, row);
        upsertRaw(db, t, { ...filled, updated_at: Math.max(row.updated_at ?? 0, 1) } as RowByTable[typeof t]);
        db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)`, [t, row.id]);
        report.imported[t]++;
      }
      // Anything the file does not mention is gone. Deleted outright rather than tombstoned: the file
      // is the new truth, and a tombstone would only make the next export carry rows about nothing.
      // People are the exception: a file from before them would otherwise wipe every friend while
      // the rows that name them stay (DATA.md rule 23).
      if (replace && !(t === "people" && b.people === undefined)) {
        for (const row of listRows(db, t, "1=1")) {
          if (keep.has(row.id)) continue;
          db.run(`DELETE FROM ${t} WHERE id=?`, [row.id]);
          report.removed++;
        }
      }
    }
    // A file from a build before v18 has no `preset` on its categories, so a ready-made category
    // restored into a fresh database would never be translated. The same backfill the v18 migration
    // ran: only rows still NULL, matched by English name and folder, and `updated_at` left alone
    // (DATA.md rule 16). A file from v18 on says what each row is (a compact one by omitting NULL),
    // so it is taken at its word.
    if (fileSchema < PRESET_SINCE_SCHEMA && report.imported.categories) for (const stmt of presetBackfillSql()) db.run(stmt);
    if (replace) { db.run(`DELETE FROM sync_outbox`); db.run(`DELETE FROM change_log`); db.run(`DELETE FROM meta WHERE key='last_pulled_seq'`); }
    // Rates are keyed by (base, quote, day) rather than by id, so "newer wins" is `fetched_at`:
    // a rate this phone looked up (or was given) more recently is not overwritten by an older backup.
    for (const r of b.rates ?? []) {
      if (!r?.base || !r.quote || !r.day || typeof r.rate !== "number") { report.skipped++; continue; }
      const cur = db.get<{ fetched_at: number }>(`SELECT fetched_at FROM exchange_rates WHERE base=? AND quote=? AND day=?`, [r.base, r.quote, r.day]);
      if (cur && cur.fetched_at >= (r.fetched_at ?? 0)) { report.skipped++; continue; }
      db.run(`INSERT OR REPLACE INTO exchange_rates(base, quote, day, rate, fetched_at) VALUES (?,?,?,?,?)`, [r.base, r.quote, r.day, r.rate, r.fetched_at ?? 0]);
      report.rates++;
    }
    const languageMeansPick = fileSchema >= LANGUAGE_SINCE_SCHEMA;
    if (opts.applySettings !== false) for (const [k, v] of Object.entries(b.settings ?? {})) {
      if (!(BACKUP_META_KEYS as readonly string[]).includes(k)) continue;
      if (k === "language" && !languageMeansPick) continue;
      setMeta(db, k, String(v)); report.settings++;
    }
  });
  return report;
}

export { nowMs as backupNow };
