import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import { toCsv } from "@kopiyka/core";
import { APP_GROUP } from "@/db";

export const PARSE_LOG_FILE = "parse-log.jsonl";

export type ParseOutcome = "unreadable" | "ignored" | "failed";

export interface ParseEntry {
  at: string;
  outcome: ParseOutcome;
  text: string;
  amount?: number | null;
  currency?: string | null;
  merchant?: string | null;
  card?: string | null;
  account?: string | null;
  note?: string | null;
}

export function parseLogCount(): number {
  try {
    const f = logFile();
    return f?.exists ? f.textSync().split("\n").filter((l) => l.trim()).length : 0;
  } catch {
    return 0;
  }
}

function logFile(): File | null {
  if (Platform.OS !== "ios") return null;
  const dir: Directory | undefined = Paths.appleSharedContainers[APP_GROUP];
  return dir ? new File(dir, PARSE_LOG_FILE) : null;
}

export function readParseLog(): ParseEntry[] {
  try {
    const f = logFile();
    if (!f?.exists) return [];
    const out: ParseEntry[] = [];
    for (const line of f.textSync().split("\n")) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line) as ParseEntry); } catch { }
    }
    return out.reverse();
  } catch {
    return [];
  }
}

export function clearParseLog(): void {
  const f = logFile();
  if (f?.exists) f.delete();
}

const CSV_COLUMNS = ["at", "outcome", "amount", "currency", "merchant", "card", "account", "note", "text"] as const;

export function parseLogCsv(entries: ParseEntry[]): string {
  return toCsv(entries.map((e) => ({ ...e, amount: e.amount ?? "", note: e.note ?? "" })), [...CSV_COLUMNS]);
}
