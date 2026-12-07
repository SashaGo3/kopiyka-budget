import * as SQLite from "expo-sqlite";
import { exportBackup, importBackup, setMeta, type Row, type SqlDriver, type SqlParam } from "@kopiyka/core";
import { mutate } from "@/store";
import { backupNow, importSummary } from "@/lib/backup";
import { getLanguage } from "@/i18n";
import { todayLocal } from "@/lib/dates";
import { buildDemo, DEMO_LANGUAGES } from "../../scripts/screenshots/demo-build";

const MESSAGES: Record<string, () => Record<string, string>> = {
  en: () => require("../../scripts/screenshots/i18n/en.json"),
  uk: () => require("../../scripts/screenshots/i18n/uk.json"),
};

function memoryDb(): { db: SqlDriver; close: () => void } {
  const native = SQLite.openDatabaseSync(":memory:");
  let depth = 0;
  const db: SqlDriver = {
    run: (sql, params = []) => { native.runSync(sql, params as SQLite.SQLiteBindParams); },
    all: <T extends Row>(sql: string, params: SqlParam[] = []) => native.getAllSync<T>(sql, params as SQLite.SQLiteBindParams),
    get: <T extends Row>(sql: string, params: SqlParam[] = []) => native.getFirstSync<T>(sql, params as SQLite.SQLiteBindParams) ?? undefined,
    transaction: <T>(fn: () => T): T => {
      if (depth > 0) return fn();
      depth++;
      let result!: T;
      try { native.withTransactionSync(() => { result = fn(); }); } finally { depth--; }
      return result;
    },
  };
  return { db, close: () => native.closeSync() };
}

export async function loadDemoData(): Promise<{ summary: string; safety: string | null }> {
  if (!__DEV__) throw new Error("test data is for development builds only");
  const safety = await backupNow("before test data");
  const lang = DEMO_LANGUAGES.includes(getLanguage()) && MESSAGES[getLanguage()] ? getLanguage() : "en";
  const mem = memoryDb();
  try {
    buildDemo(mem.db, { lang, today: todayLocal(), messages: MESSAGES[lang]!() });
    const backup = exportBackup(mem.db, { includeDeleted: false });
    const r = mutate((d) => {
      const report = importBackup(d, backup, { mode: "replace", applySettings: true });
      setMeta(d, "onboarded", "1");
      return report;
    });
    return { summary: importSummary(r, "replace"), safety: safety?.name ?? null };
  } finally {
    mem.close();
  }
}
