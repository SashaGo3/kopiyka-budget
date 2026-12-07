import * as SQLite from "expo-sqlite";
import { Paths } from "expo-file-system";
import { Platform } from "react-native";
import { migrate, type Row, type SqlDriver, type SqlParam } from "@kopiyka/core";
import { KPBridge } from "@/lib/bridge";

export const APP_GROUP = "group.dev.kopiyka";
export const DB_NAME = "kopiyka.db";

function sharedDirectory(): string | undefined {
  if (Platform.OS !== "ios") return undefined;
  try {
    const dir = Paths.appleSharedContainers[APP_GROUP];
    return dir?.uri.replace(/^file:\/\//, "").replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

export const dbDirectory = sharedDirectory();
KPBridge.claimDatabase();
const native = SQLite.openDatabaseSync(DB_NAME, { useNewConnection: false }, dbDirectory);
native.execSync("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;");

let depth = 0;
export const db: SqlDriver = {
  run: (sql, params = []) => { native.runSync(sql, params as SQLite.SQLiteBindParams); },
  all: <T extends Row>(sql: string, params: SqlParam[] = []) => native.getAllSync<T>(sql, params as SQLite.SQLiteBindParams),
  get: <T extends Row>(sql: string, params: SqlParam[] = []) => (native.getFirstSync<T>(sql, params as SQLite.SQLiteBindParams) ?? undefined),
  transaction: <T>(fn: () => T): T => {
    if (depth > 0) return fn();
    depth++;
    let result!: T;
    try { native.withTransactionSync(() => { result = fn(); }); } finally { depth--; }
    return result;
  },
};

migrate(db);

try {
  const check = native.getFirstSync<{ quick_check: string }>("PRAGMA quick_check")?.quick_check;
  if (check && check !== "ok") { native.execSync("REINDEX"); console.warn("[db] rebuilt indexes:", check); }
} catch (e) { console.warn("[db] integrity check failed", e); }
