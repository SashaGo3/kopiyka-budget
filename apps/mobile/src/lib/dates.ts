import { compactDayLabel } from "@kopiyka/core";
import { getLocale, t } from "@/i18n";

export function localIso(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const oh = pad(Math.floor(Math.abs(off) / 60)), om = pad(Math.abs(off) % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${oh}:${om}`;
}

export function todayLocal(d = new Date()): string {
  return localIso(d).slice(0, 10);
}

export function monthBounds(day: string): { start: string; end: string; label: string } {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const end = `${ny}-${String(nm).padStart(2, "0")}-01`;
  const label = t("dates.monthYear", { month: monthLong(m), year: y });
  return { start, end, label };
}

export function shiftMonth(day: string, delta: number): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function dayLabel(iso: string, today = todayLocal()): string {
  const day = iso.slice(0, 10);
  if (day === today) return t("common.today");
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (day === todayLocal(y)) return t("common.yesterday");
  const d = new Date(day + "T12:00:00");
  return d.toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function fullDayLabel(iso: string): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00");
  return d.toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function dayChipLabel(iso: string, today = todayLocal()): string {
  const day = iso.slice(0, 10);
  if (day === today) return t("common.today");
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (day === todayLocal(y)) return t("common.yesterday");
  return compactDayLabel(day, getLocale());
}

export function timeLabel(iso: string): string {
  return iso.slice(11, 16);
}

export function dayWithNow(day: string): string {
  const now = new Date();
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return localIso(new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()));
}

export function withTime(iso: string, hhmm: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(":").map(Number) as [number, number];
  return localIso(new Date(y, m - 1, d, hh, mm, 0));
}

const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;
export function monthShort(m: number): string { return t(`dates.short.${MONTH_KEYS[(m - 1 + 12) % 12]!}`); }
export function monthLong(m: number): string { return t(`dates.long.${MONTH_KEYS[(m - 1 + 12) % 12]!}`); }
export function dayMonth(day: number, m: number): string { return t("dates.dayMonth", { day, month: monthShort(m) }); }

export function humanDayTime(day: string, time?: string | null, today = todayLocal(), withYear = false): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const sameYear = y === Number(today.slice(0, 4));
  const base = sameYear && !withYear ? dayMonth(d, m) : t("dates.dayMonthYear", { day: d, month: monthShort(m), year: y });
  return time ? t("common.atTime", { day: base, time }) : base;
}

export function periodLabel(start: string, end: string): string {
  const last = new Date(Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10)) - 1));
  const f = (s: string) => dayMonth(Number(s.slice(8, 10)), Number(s.slice(5, 7)));
  return `${f(start)} – ${f(last.toISOString().slice(0, 10))}`;
}

export function monthPill(day: string): string {
  return t("dates.monthYear", { month: monthShort(Number(day.slice(5, 7))), year: day.slice(0, 4) });
}
