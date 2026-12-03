import { useCallback, useState, useSyncExternalStore } from "react";
import * as Haptics from "expo-haptics";
import { AppState, InteractionManager } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import {
  backupDue, backupFileName, exportBackup, importBackup, getMeta, setMeta, localDay, parseBackupName, retentionPlan,
  DEFAULT_BACKUP_POLICY, type BackupPolicy, type ImportMode,
} from "@kopiyka/core";
import { db } from "@/db";
import { KPBridge } from "@/lib/bridge";
import { dayLabel, todayLocal } from "@/lib/dates";
import { SIDE_EFFECT_DELAY_MS, mutate, notifyChange, onAfterWrite, refreshQueries } from "@/store";
import { getBackupKeepDays } from "@/lib/settings";
import { t } from "@/i18n";
import { localPhotoNames, photoPath } from "@/lib/photos";

type Native = {
  location(): Promise<{ dir: string; icloud: boolean; available: boolean }>;
  list(): Promise<{ name: string; day: string; size: number; downloaded: boolean }[]>;
  write(day: string, name: string, contents: string): Promise<string>;
  read(day: string, name: string): Promise<string>;
  remove(day: string, name: string): Promise<void>;
  photos(): Promise<string[]>;
  putPhoto(name: string, path: string): Promise<void>;
  getPhoto(name: string, path: string): Promise<void>;
};
const native = requireOptionalNativeModule<Native>("KPBackup");

export const BACKUP_POLICY: BackupPolicy = { ...DEFAULT_BACKUP_POLICY, debounceMs: 20_000, minIntervalMs: 5 * 60_000 };

export function backupPolicy(): BackupPolicy { return { ...BACKUP_POLICY, keepDays: getBackupKeepDays() }; }

export interface BackupEntry { name: string; day: string; time: number; size: number; downloaded: boolean }

export interface BackupState {
  supported: boolean;
  enabled: boolean;
  icloud: boolean;
  busy: boolean;
  error: string | null;
  last: { at: number; file: string } | null;
  count: number;
  today: number;
  dirty: boolean;
  sync: boolean;
  syncing: boolean;
  lastSync: { at: number; rows: number } | null;
}

const META_ON = "icloud_backup";
const META_AT = "backup_last_at";
const META_FILE = "backup_last_file";
const META_DIRTY = "backup_dirty";
const META_SYNC_ON = "icloud_sync";
const META_SYNC_SEEN = "sync_seen";
const META_SYNC_AT = "sync_last_at";
const META_SYNC_ROWS = "sync_last_rows";

const enabled = () => (getMeta(db, META_ON) ?? "1") === "1";
const syncEnabled = () => (getMeta(db, META_SYNC_ON) ?? "1") === "1";
function lastSyncState(): { at: number; rows: number } | null {
  const at = Number(getMeta(db, META_SYNC_AT) ?? 0);
  return at ? { at, rows: Number(getMeta(db, META_SYNC_ROWS) ?? 0) } : null;
}
const lastAt = () => Number(getMeta(db, META_AT) ?? 0);
const dirty = () => getMeta(db, META_DIRTY) === "1";
const hasData = () => (db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM accounts`)?.n ?? 0) > 0;

let state: BackupState = { supported: native != null, enabled: enabled(), icloud: false, busy: false, error: null, last: null, count: 0, today: 0, dirty: false,
  sync: syncEnabled(), syncing: false, lastSync: lastSyncState() };
const subs = new Set<() => void>();
function set(patch: Partial<BackupState>) { state = { ...state, ...patch }; for (const s of subs) s(); }
export function getBackupState(): BackupState { return state; }
export function lastBackupLine(at: number | undefined): string {
  if (!at) return t("data.noBackup");
  return t("data.lastBackup", { when: backupWhen(at) });
}

export function backupWhen(at: number): string {
  const d = new Date(at);
  return t("common.atTime", { day: dayLabel(todayLocal(d)), time: d.toTimeString().slice(0, 5) });
}

export function joinList(items: string[]): string {
  if (items.length < 2) return items[0] ?? "";
  const head = items.slice(0, -1).reduce((a, b) => t("data.list.comma", { first: a, next: b }));
  return t("data.list.two", { first: head, last: items[items.length - 1]! });
}

export function importSummary(r: ReturnType<typeof importBackup>, mode: ImportMode = "merge", extra: { rates?: boolean; photos?: number } = {}): string {
  const i = r.imported;
  const parts = [
    t("data.count.transactions", { count: i.transactions }), t("data.count.accounts", { count: i.accounts }),
    t("data.count.categories", { count: i.categories }), t("data.count.tags", { count: i.tags }),
  ];
  if (i.recurring_rules) parts.push(t("data.count.recurring", { count: i.recurring_rules }));
  if (i.budgets) parts.push(t("data.count.budgets", { count: i.budgets }));
  if (extra.rates && r.rates) parts.push(t("data.count.rates", { count: r.rates }));
  if (extra.photos) parts.push(t("data.count.photos", { count: extra.photos }));
  const list = parts.join(", ");
  const total = Object.values(i).reduce((a, b) => a + b, 0);
  return mode === "replace" ? t("data.summary.removed", { list, total, removed: r.removed }) : t("data.summary.skipped", { list, total, skipped: r.skipped });
}

export function useBackupState(): BackupState {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => state, () => state);
}

export function setBackupEnabled(on: boolean): void {
  setMeta(db, META_ON, on ? "1" : "0");
  set({ enabled: on });
  if (on) void tick();
}

export function setSyncEnabled(on: boolean): void {
  setMeta(db, META_SYNC_ON, on ? "1" : "0");
  set({ sync: on });
  if (on) void pullFromCloud("switched on");
}

export async function listBackups(): Promise<BackupEntry[]> {
  if (!native) return [];
  const raw = await native.list();
  return raw.flatMap((f) => { const p = parseBackupName(f.name); return p ? [{ ...f, time: p.time }] : []; })
    .sort((a, b) => b.time - a.time);
}

async function refresh(): Promise<void> {
  if (!native) return;
  try {
    const [loc, files] = await Promise.all([native.location(), listBackups()]);
    const at = lastAt();
    set({
      icloud: loc.icloud, enabled: enabled(), dirty: dirty(), error: null,
      last: at ? { at, file: getMeta(db, META_FILE) ?? "" } : null,
      count: files.length, today: files.filter((f) => f.day === localDay(new Date())).length,
      sync: syncEnabled(), lastSync: lastSyncState(),
    });
  } catch (e) { set({ error: (e as Error).message }); }
}

const PHOTO_BATCH = 25;

export interface PhotoBackupState { local: number; kept: number; pending: number; icloud: boolean }

async function mirrorAvailable(): Promise<boolean> {
  if (!native) return false;
  try { return (await native.location()).icloud; } catch { return false; }
}

export async function photoBackupState(): Promise<PhotoBackupState> {
  const local = localPhotoNames().length;
  if (!(await mirrorAvailable())) return { local, kept: 0, pending: local, icloud: false };
  const kept = new Set(await native!.photos());
  return { local, kept: kept.size, pending: localPhotoNames().filter((n) => !kept.has(n)).length, icloud: true };
}

export async function mirrorPhotos(limit = PHOTO_BATCH): Promise<number> {
  if (!native || !(await mirrorAvailable())) return 0;
  const kept = new Set(await native.photos());
  let n = 0;
  for (const name of localPhotoNames().filter((p) => !kept.has(p)).slice(0, limit)) {
    try { await native.putPhoto(name, photoPath(name)); n++; } catch { }
  }
  return n;
}

export async function restorePhotos(limit = 1000): Promise<number> {
  if (!native || !(await mirrorAvailable())) return 0;
  const have = new Set(localPhotoNames());
  const kept = new Set(await native.photos());
  const wanted = db.all<{ photo: string }>(`SELECT DISTINCT photo FROM transactions WHERE deleted=0 AND photo IS NOT NULL AND photo<>''`).map((r) => r.photo);
  let n = 0;
  for (const name of wanted.filter((p) => !have.has(p) && kept.has(p)).slice(0, limit)) {
    try { await native.getPhoto(name, photoPath(name)); n++; } catch { }
  }
  return n;
}

export async function applyRetention(known?: BackupEntry[], now = new Date()): Promise<number> {
  if (!native) return 0;
  const files = known ?? await listBackups();
  const seen = readSeen();
  let n = 0;
  for (const f of retentionPlan(files, backupPolicy(), now)) {
    if (syncEnabled() && seen !== null && !seen.has(f.name)) continue;
    try { await native.remove(f.day, f.name); n++; } catch { }
  }
  if (n && !known) await refresh();
  return n;
}

let inflight: Promise<BackupEntry | null> | null = null;

export function backupNow(reason = "manual"): Promise<BackupEntry | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    if (!native || !hasData()) return null;
    set({ busy: true, error: null });
    try {
      const now = new Date();
      const day = localDay(now), name = backupFileName(now);
      const json = JSON.stringify(exportBackup(db, { includeDeleted: true, now: () => now, compact: true }));
      await native.write(day, name, json);
      if (outOfTime()) return null;
      setMeta(db, META_AT, String(now.getTime()));
      setMeta(db, META_FILE, name);
      setMeta(db, META_DIRTY, "0");
      const files = await listBackups();
      const seen = readSeen();
      if (seen && !outOfTime()) { seen.add(name); writeSeen(seen, files.map((f) => f.name).concat(name)); }
      await applyRetention(files, now);
      if (__DEV__) console.log(`[backup] ${reason}: ${name} ${(json.length / 1024).toFixed(0)} KB`);
      void mirrorPhotos().catch(() => { });
      return { name, day, time: now.getTime(), size: json.length, downloaded: true };
    } catch (e) {
      set({ error: (e as Error).message });
      return null;
    } finally {
      inflight = null;
      set({ busy: false });
      await refresh();
    }
  })();
  return inflight;
}

export async function restoreBackup(entry: Pick<BackupEntry, "day" | "name">, mode: ImportMode = "merge", opts: { photos?: "wait" | "background" } = {}): Promise<string> {
  if (!native) throw new Error(t("data.backupsNeedNative"));
  const text = await native.read(entry.day, entry.name);
  const r = mutate((d) => importBackup(d, text, { mode }));
  if (opts.photos === "background") void restorePhotos().catch(() => { });
  const photos = opts.photos === "background" ? 0 : await restorePhotos();
  return importSummary(r, mode, { rates: true, photos });
}

export const SYNC_INTERVAL_MS = 5 * 60_000;

function readSeen(): Set<string> | null {
  const raw = getMeta(db, META_SYNC_SEEN);
  if (raw == null) return null;
  try { const v: unknown = JSON.parse(raw); return new Set(Array.isArray(v) ? (v as string[]) : []); } catch { return new Set(); }
}
function writeSeen(seen: Iterable<string>, alive?: string[]): void {
  const keep = alive ? new Set(alive) : null;
  setMeta(db, META_SYNC_SEEN, JSON.stringify([...seen].filter((n) => !keep || keep.has(n))));
}

function markChecked(rows: number): void {
  const at = Date.now();
  setMeta(db, META_SYNC_AT, String(at));
  setMeta(db, META_SYNC_ROWS, String(rows));
  set({ lastSync: { at, rows } });
}

let pulling: Promise<number> | null = null;

export function pullFromCloud(reason = "poll"): Promise<number> {
  if (pulling) return pulling;
  pulling = (async () => {
    if (!native || !syncEnabled()) return 0;
    try {
      const files = await listBackups();
      const names = files.map((f) => f.name);
      const seen = readSeen();
      if (outOfTime()) return 0;
      if (seen === null) { if (hasData()) { writeSeen(names); markChecked(0); } return 0; }
      const fresh = files.filter((f) => !seen.has(f.name)).sort((a, z) => a.time - z.time);
      if (!fresh.length) { writeSeen(seen, names); markChecked(0); return 0; }
      set({ syncing: true, error: null });
      await new Promise<void>((resolve) => { InteractionManager.runAfterInteractions(() => resolve()); });
      let rows = 0;
      for (const f of fresh) {
        let text: string;
        try { text = await native.read(f.day, f.name); } catch { continue; }
        if (outOfTime()) break;
        seen.add(f.name);
        try {
          const r = importBackup(db, text, { mode: "merge", applySettings: false });
          rows += Object.values(r.imported).reduce((a, b) => a + b, 0) + r.rates;
        } catch (e) { if (__DEV__) console.log(`[sync] ${f.name} unreadable: ${(e as Error).message}`); }
      }
      if (!outOfTime()) { writeSeen(seen, names); markChecked(rows); }
      if (__DEV__) console.log(`[sync] ${reason}: ${fresh.length} new file(s), ${rows} rows`);
      if (rows) {
        notifyChange();
        void restorePhotos(200).catch(() => { });
      }
      return rows;
    } catch (e) {
      set({ error: (e as Error).message });
      return 0;
    } finally {
      pulling = null;
      set({ syncing: false });
      await refresh();
    }
  })();
  return pulling;
}

export async function findRestorable(): Promise<BackupEntry | null> {
  if (!native || !syncEnabled()) return null;
  const files = await listBackups();
  const newest = files[0];
  if (!newest) return null;
  const seen = readSeen();
  return seen?.has(newest.name) ? null : newest;
}

export async function markContainerSeen(): Promise<void> {
  if (!native) return;
  const files = await listBackups();
  const names = files.map((f) => f.name);
  const seen = readSeen() ?? new Set<string>();
  for (const n of names) seen.add(n);
  writeSeen(seen, names);
  await refresh();
}

const REFRESH_MIN_MS = 500;

export function useCloudRefresh(): { refreshing: boolean; onRefresh: () => void } {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    refreshQueries();
    const started = Date.now();
    void pullFromCloud("pull to refresh").finally(() => {
      setTimeout(() => setRefreshing(false), Math.max(0, REFRESH_MIN_MS - (Date.now() - started)));
    });
  }, []);
  return { refreshing, onRefresh };
}

let timer: ReturnType<typeof setTimeout> | null = null;
function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void tick(); }, ms);
}

export async function tick(leaving = false): Promise<void> {
  if (!native) return;
  if (!leaving) await pullFromCloud("tick");
  if (!enabled() || !hasData()) return;
  const now = new Date();
  let hasToday = state.today > 0;
  if (!hasToday) { try { hasToday = (await native.list()).some((f) => f.day === localDay(now)); } catch { } }
  const due = backupDue({ now, changed: dirty(), lastAt: lastAt(), hasToday, minIntervalMs: BACKUP_POLICY.minIntervalMs });
  if (due === "wait") { schedule(Math.max(1000, lastAt() + BACKUP_POLICY.minIntervalMs - now.getTime())); return; }
  if (due) await backupNow(due);
}

const LEAVE_BUDGET_MS = 15_000;
let writesUntil: number | null = null;
function outOfTime(): boolean { return writesUntil !== null && Date.now() > writesUntil; }

let installed = false;
export function installBackupTriggers(): void {
  if (installed || !native) return;
  installed = true;
  onAfterWrite(() => {
    if (!enabled() || outOfTime()) return;
    setMeta(db, META_DIRTY, "1");
    set({ dirty: true });
    schedule(BACKUP_POLICY.debounceMs);
  });
  AppState.addEventListener("change", (s) => {
    if (s === "active") { writesUntil = null; void tick(); return; }
    if (s === "background") writesUntil = Date.now() + LEAVE_BUDGET_MS;
    let leaving: Promise<unknown> = Promise.resolve();
    if (dirty()) { if (timer) { clearTimeout(timer); timer = null; } leaving = tick(true); }
    if (s === "background") void Promise.allSettled([leaving, pulling]).then(() => setTimeout(() => KPBridge.backgroundWorkDone(), SIDE_EFFECT_DELAY_MS + 200));
  });
  setInterval(() => { if (AppState.currentState === "active") void pullFromCloud(); }, SYNC_INTERVAL_MS);
  void refresh().then(() => tick());
}
