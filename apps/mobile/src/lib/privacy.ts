import { useSyncExternalStore } from "react";
import { formatMinor } from "@kopiyka/core";
import { getHideIncome, setHideIncome } from "@/lib/settings";
import { onAfterWrite } from "@/store";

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
  (require("@/lib/widget") as typeof import("@/lib/widget")).writeWidgetSnapshot(); // eslint-disable-line @typescript-eslint/no-require-imports
}

function refreshPrivate(): void {
  const next = getHideIncome();
  if (next === on) return;
  on = next;
  listeners.forEach((l) => l());
}

onAfterWrite(refreshPrivate);

export function usePrivate(): boolean {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, isPrivate);
}

export const HIDDEN = "••••";

export function secretMinor(minor: number, currency: string): string {
  return isPrivate() ? HIDDEN : formatMinor(minor, currency);
}
