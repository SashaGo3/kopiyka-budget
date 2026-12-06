import { activeTrip, addPastTrip, daySpan, eventLook, nameWithDay, endTrip, getRow, startTrip, tripKind, tripStarted, tripStats, tripTime, type Budget, type PastTrip, type StartTrip, type TripKind, type TripStats } from "@kopiyka/core";
import { HIDDEN, isPrivate } from "@/lib/privacy";
import type { SFSymbol } from "expo-symbols";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { getBaseCurrency } from "./rates";
import { getCurrentAccount } from "./settings";
import { humanDayTime, monthShort, todayLocal } from "./dates";
import { t } from "@/i18n";

export function tripCurrency(): string {
  const cur = getCurrentAccount();
  return (cur ? getRow(db, "accounts", cur)?.currency : null) ?? getBaseCurrency();
}

export function useActiveTrip(): Budget | null { return useQuery((d) => activeTrip(d)); }

export function useTripStats(b: Budget | null): TripStats | null {
  return useQuery((d) => (b ? tripStats(d, b) : null), [b?.id, b?.updated_at]);
}

export function startTravel(p: StartTrip) { return mutate((d) => startTrip(d, p)); }
export function endTravel(budgetId: string) { return mutate((d) => endTrip(d, budgetId)); }
export function addPastTravel(p: PastTrip) { return mutate((d) => addPastTrip(d, p)); }

export function tripLine(s: TripStats): string {
  const fmt = (m: number) => (isPrivate() ? HIDDEN : (m / 100).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
  const spent = s.limited ? t("travel.line.spent", { spent: fmt(s.spent_minor), limit: fmt(s.limit_minor), currency: s.currency }) : t("travel.line.spentNoLimit", { spent: fmt(s.spent_minor), currency: s.currency });
  const day = s.active && !tripStarted(s.budget, todayLocal()) ? t("travel.line.startsOn", { date: humanDayTime(s.budget.starts, tripTime(s.budget.start_time)) })
    : s.days_left ? t("travel.line.dayOf", { day: s.day, days: s.days }) : t("travel.line.day", { day: s.day });
  return `${tripName(s)} · ${spent} · ${day}`;
}

export function nameDay(day: string): string { return humanDayTime(day, null, undefined, true); }

export function nameSpan(start: string, end: string): string {
  return daySpan(start, end, todayLocal(), (day, m, year) => (year ? t("dates.dayMonthYear", { day, month: monthShort(m), year }) : t("dates.dayMonth", { day, month: monthShort(m) })));
}

export function withSpan(name: string, start: string, end: string): string {
  return /\d/.test(name) ? name.trim() : nameWithDay(name, nameSpan(start, end));
}

export function tripName(s: Pick<TripStats, "name" | "budget">): string { return s.name ?? t("travel.untitled", { kind: tripKind(s.budget) }); }

export function eventIcon(b: Budget, name?: string | null): { icon: SFSymbol; color: string } {
  const look = eventLook(b, name ?? (b.tag_id ? getRow(db, "tags", b.tag_id)?.name : null) ?? b.name);
  return { icon: look.icon as SFSymbol, color: look.color };
}

export function tripLook(kind: TripKind | Pick<Budget, "kind"> | null | undefined): { icon: SFSymbol; color: string } {
  return tripKind(typeof kind === "string" ? { kind } : kind) === "event" ? { icon: "party.popper.fill", color: "#FF2D55" } : { icon: "airplane", color: "#0A84FF" };
}
