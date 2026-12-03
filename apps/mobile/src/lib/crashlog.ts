import { File, Paths } from "expo-file-system";
import Constants from "expo-constants";

export type CrashRecord = { at: string; fatal: boolean; message: string; stack?: string; version: string };

const FILE_NAME = "last-crash.json";
const file = () => new File(Paths.document, FILE_NAME);

function appVersion(): string {
  const cfg = Constants.expoConfig;
  const build = cfg?.ios?.buildNumber ?? (cfg?.android?.versionCode ? String(cfg.android.versionCode) : undefined);
  return `${cfg?.version ?? "?"}${build ? ` (${build})` : ""}`;
}

export function recordCrash(error: unknown, fatal: boolean): void {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const record: CrashRecord = { at: new Date().toISOString(), fatal, message: e.message, stack: e.stack, version: appVersion() };
    file().write(JSON.stringify(record));
  } catch {
  }
}

export function installCrashLog(): void {
  const prev = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, fatal) => {
    recordCrash(error, !!fatal);
    if (__DEV__) console.log("UNCAUGHT", fatal ? "fatal" : "", (error as Error)?.stack ?? error);
    prev(error, fatal);
  });
}

export function readLastCrash(): CrashRecord | null {
  try {
    const f = file();
    if (!f.exists) return null;
    return JSON.parse(f.textSync()) as CrashRecord;
  } catch {
    return null;
  }
}

export function clearLastCrash(): void {
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
  }
}
