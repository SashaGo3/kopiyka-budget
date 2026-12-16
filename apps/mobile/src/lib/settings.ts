import { CATEGORY_ORDER_KEY, DEFAULT_WAIT_DAYS, getCategoryOrder, getHome, type CategoryOrder, getMeta, locationIgnoredIds, setHome, setLocationIgnoreChoice, setMeta } from "@kopiyka/core";
import { db } from "@/db";
import { notifyChange } from "@/store";
import { t } from "@/i18n";

function read(key: string): string | null { return getMeta(db, key); }
function write(key: string, value: string): void { setMeta(db, key, value); notifyChange(); }

export function getShortcutNotify(): boolean { return read("shortcut_notify") !== "0"; }
export function setShortcutNotify(on: boolean): void { write("shortcut_notify", on ? "1" : "0"); }

export const DEFAULT_PENDING_REMINDER = "22:00";
export function getPendingReminder(): string | null {
  const v = read("pending_reminder");
  if (v === "off") return null;
  return v && /^\d{2}:\d{2}$/.test(v) ? v : DEFAULT_PENDING_REMINDER;
}
export function setPendingReminder(time: string | null): void { write("pending_reminder", time ?? "off"); }

export function getRecurringWait(): boolean { return read("recurring_wait") === "1"; }
export function setRecurringWait(on: boolean): void { write("recurring_wait", on ? "1" : "0"); }

export const WAIT_DAYS_OPTIONS = [1, 2, 3, 5, 7, 10, 14, 21, 30] as const;

export function getRecurringWaitDays(): number {
  const v = Math.floor(Number(read("recurring_wait_days") ?? DEFAULT_WAIT_DAYS));
  return Number.isFinite(v) && v >= 1 ? v : DEFAULT_WAIT_DAYS;
}
export function setRecurringWaitDays(d: number): void { write("recurring_wait_days", String(Math.max(1, Math.floor(d)))); }

export function waitDefaultDays(): number { return getRecurringWait() ? getRecurringWaitDays() : 0; }

export function getReminderDaysBefore(): number { const v = Number(read("recurring_notify_days_before") ?? 1); return Number.isFinite(v) && v >= 0 ? v : 1; }
export function setReminderDaysBefore(d: number): void { write("recurring_notify_days_before", String(d)); }

export function getLocationEnabled(): boolean { return read("location_enabled") === "1"; }
export function setLocationEnabled(on: boolean): void { write("location_enabled", on ? "1" : "0"); }
export function getHomeLocation(): { lat: number; lon: number; place: string | null } | null { return getHome(db); }
export function setHomeLocation(home: { lat: number; lon: number; place: string | null } | null): void { setHome(db, home); notifyChange(); }
export function getLocationIgnoreIds(): string[] { return [...locationIgnoredIds(db)]; }
export function setLocationIgnoreIds(ids: string[]): void { setLocationIgnoreChoice(db, ids); notifyChange(); }

export function getShowBalance(): boolean { return read("show_balance") === "1"; }
export function setShowBalance(on: boolean): void { write("show_balance", on ? "1" : "0"); }
export function getEventCardOpen(): boolean { return read("event_card_open") === "1"; }
export function setEventCardOpen(on: boolean): void { write("event_card_open", on ? "1" : "0"); }
export function getShowPerDay(): boolean { return read("show_per_day") !== "0"; }
export function setShowPerDay(on: boolean): void { write("show_per_day", on ? "1" : "0"); }

export type BudgetsSection = "owed" | "budgets" | "spending" | "travel";
export const BUDGETS_SECTIONS: BudgetsSection[] = ["owed", "budgets", "spending", "travel"];
export function getBudgetsSections(): BudgetsSection[] {
  let saved: unknown = [];
  try { saved = JSON.parse(read("budgets_sections") ?? "[]"); } catch { }
  const known = [...new Set((Array.isArray(saved) ? saved : []).filter((x): x is BudgetsSection => BUDGETS_SECTIONS.includes(x as BudgetsSection)))];
  const missing = BUDGETS_SECTIONS.filter((x) => !known.includes(x));
  const first = missing.filter((x) => x === "owed");
  return [...first, ...known, ...missing.filter((x) => x !== "owed")];
}
export function setBudgetsSections(order: BudgetsSection[]): void { write("budgets_sections", JSON.stringify(order)); }

export function getCategoryOrderSetting(): CategoryOrder { return getCategoryOrder(db); }
export function setCategoryOrderSetting(v: CategoryOrder): void { write(CATEGORY_ORDER_KEY, v); }

export function getHideIncome(): boolean { return read("hide_income") === "1"; }
export function setHideIncome(on: boolean): void { write("hide_income", on ? "1" : "0"); }

export function getBudgetScope(): string { return read("budget_scope") ?? ""; }
export function setBudgetScope(s: string): void { write("budget_scope", s); }

export function getCurrentAccount(): string { return read("current_account") ?? ""; }
export function setCurrentAccount(id: string): void { write("current_account", id); setBudgetScope(id); }

export const BACKUP_KEEP_DAYS_OPTIONS = [3, 7, 14, 30, 90] as const;
export const DEFAULT_KEEP_DAYS = 30;
export function getBackupKeepDays(): number {
  const v = Number(read("backup_keep_days") ?? DEFAULT_KEEP_DAYS);
  return (BACKUP_KEEP_DAYS_OPTIONS as readonly number[]).includes(v) ? v : DEFAULT_KEEP_DAYS;
}
export function setBackupKeepDays(n: number): void { write("backup_keep_days", String(n)); }

export function reminderLabel(days: number): string { return t("data.reminder.before", { count: days }); }

export function reminderOptions(): { value: string; label: string }[] {
  return [0, 1, 2, 3, 7].map((d) => ({ value: String(d), label: reminderLabel(d) }));
}

export function getLogSpot(): string | null { return read("log_spot"); }
export function setLogSpot(v: string): void { write("log_spot", v); }

export type ShareFormat = "picture" | "text" | "pdf";
export function getShareFormat(): ShareFormat { const v = read("share_format"); return v === "text" || v === "pdf" ? v : "picture"; }
export function setShareFormat(f: ShareFormat): void { if (read("share_format") !== f) write("share_format", f); }
