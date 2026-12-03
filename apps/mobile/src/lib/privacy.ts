import { useSyncExternalStore } from "react";
import { formatMinor } from "@kopiyka/core";
import { getHideIncome, setHideIncome } from "@/lib/settings";
import { onAfterWrite } from "@/store";

/**
 * Private mode: the app shown to someone else. What it hides is everything that adds up to what you
 * earn or have — income, every total, balances, net worth, budgets' amounts, forecasts — and what it
 * keeps is what makes the app make sense: single entries, categories, dates, bars and percentages.
 *
 * Stored under the `hide_income` meta key it grew out of (DATA.md rule 7): a phone that hid income
 * before is private now, and backups carry it as they always did. Read here through one subscribed
 * value, not a query per amount — a list draws hundreds of `Money`s.
 */
let on: boolean | null = null;
const listeners = new Set<() => void>();

export function isPrivate(): boolean {
  if (on === null) on = getHideIncome();
  return on;
}

export function setPrivate(next: boolean): void {
  setHideIncome(next);
  on = next;
  listeners.forEach((l) => l());
  // The watch draws totals as dots too; nothing else rebuilds its state for a setting.
  (require("@/lib/widget") as typeof import("@/lib/widget")).writeWidgetSnapshot(); // eslint-disable-line @typescript-eslint/no-require-imports
}

/** Re-read after a restore or anything else that wrote the setting behind this module's back. */
function refreshPrivate(): void {
  const next = getHideIncome();
  if (next === on) return;
  on = next;
  listeners.forEach((l) => l());
}

// A restore, a merge from the other device or the demo data can change it: one meta read per write
// batch, and a redraw only when the answer moved.
onAfterWrite(refreshPrivate);

export function usePrivate(): boolean {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, isPrivate);
}

/** What a hidden amount reads as. */
export const HIDDEN = "••••";

/**
 * `formatMinor` for a total shown in text ("332.60 of 600.00 EUR spent"): dots in private mode. The
 * component calling it subscribes with `usePrivate()`, so it is drawn again when the mode changes.
 * Never for a value handed on (a route param, a field): that is data, not display.
 */
export function secretMinor(minor: number, currency: string): string {
  return isPrivate() ? HIDDEN : formatMinor(minor, currency);
}
