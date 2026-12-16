import type { SqlDriver } from "./db";
import { nowMs } from "./db";
import type { RowByTable, Synced, SyncedTable } from "./models";
import { DEFAULT_DEBT_NOTIFY_TIME, SYNCED_TABLES } from "./models";
import { getMeta, setMeta } from "./schema";
import { presetBackfillSql } from "./presetData";
import { debtPeopleSql } from "./debtPeople";
import { KopiykaError } from "./errors";
import { getRow, listRows, upsertRaw } from "./repo";

export const BACKUP_FORMAT = "kopiyka-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_META_KEYS = [
  "period_start_day", "base_currency", "recurring_notify_days_before",
  "location_enabled", "home_lat", "home_lon", "home_place",
  "current_account", "budget_scope", "hide_income", "show_balance", "backup_keep_days",
  "shortcut_notify", "recurring_wait", "recurring_wait_days", "budgets_sections", "language", "theme", "appearance",
  "recurring_dismissed", "location_ignore", "location_allow", "category_order", "insight_hints_dismissed",
  "category_names_seen", "pending_reminder", "log_spot", "show_per_day", "event_card_open", "share_format",
] as const;

const LANGUAGE_SINCE_SCHEMA = 18;
const PRESET_SINCE_SCHEMA = 18;

export interface BackupRate { base: string; quote: string; day: string; rate: number; fetched_at: number; [k: string]: unknown }

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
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
  people?: RowByTable["people"][];
  rates?: BackupRate[];
}

const TOMBSTONE_AGE_MS = 30 * 24 * 60 * 60_000;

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

function withDefaults<T extends SyncedTable>(table: T, row: Partial<RowByTable[T]>): RowByTable[T] {
  return { ...ROW_DEFAULTS[table], ...row } as unknown as RowByTable[T];
}

export interface BackupReport { imported: Record<SyncedTable, number>; skipped: number; settings: number; rates: number; removed: number }

export type ImportMode = "merge" | "replace";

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
        if (!replace && existing && existing.updated_at >= row.updated_at) { report.skipped++; continue; }
        const filled = withDefaults(t, row);
        upsertRaw(db, t, { ...filled, updated_at: Math.max(row.updated_at ?? 0, 1) } as RowByTable[typeof t]);
        db.run(`INSERT OR IGNORE INTO sync_outbox(tbl, id) VALUES (?, ?)`, [t, row.id]);
        report.imported[t]++;
      }
      if (replace && !(t === "people" && b.people === undefined)) {
        for (const row of listRows(db, t, "1=1")) {
          if (keep.has(row.id)) continue;
          db.run(`DELETE FROM ${t} WHERE id=?`, [row.id]);
          report.removed++;
        }
      }
    }
    if (fileSchema < PRESET_SINCE_SCHEMA && report.imported.categories) for (const stmt of presetBackfillSql()) db.run(stmt);
    if (report.imported.debts || report.imported.people) for (const stmt of debtPeopleSql()) db.run(stmt);
    if (replace) { db.run(`DELETE FROM sync_outbox`); db.run(`DELETE FROM change_log`); db.run(`DELETE FROM meta WHERE key='last_pulled_seq'`); }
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
