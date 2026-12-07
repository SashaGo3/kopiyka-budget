import type { SqlDriver } from "./db";
import type { Frequency, RecurringRule } from "./models";
import { createTransaction, listRows, save } from "./repo";

export function addPeriod(day: string, freq: Frequency, interval: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  switch (freq) {
    case "daily": return iso(new Date(Date.UTC(y, m - 1, d + interval)));
    case "weekly": return iso(new Date(Date.UTC(y, m - 1, d + 7 * interval)));
    case "monthly": return clampDay(y, m - 1 + interval, d);
    case "yearly": return clampDay(y + interval, m - 1, d);
  }
}

export function nextOccurrenceAfter(last: string, freq: Frequency, interval: number, today: string): string {
  let next = addPeriod(last, freq, interval);
  for (let guard = 0; guard < 5000 && next < today; guard++) {
    const after = addPeriod(next, freq, interval);
    if (after <= next) break;
    next = after;
  }
  return next;
}

function clampDay(y: number, monthIndex: number, d: number): string {
  const first = new Date(Date.UTC(y, monthIndex, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return iso(first);
}

function iso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

type RuleLike = Pick<RecurringRule, "frequency" | "interval" | "next_date" | "end_date" | "active">;

export function upcomingOccurrences(rule: RuleLike, count: number): string[] {
  if (!rule.active) return [];
  const out: string[] = [];
  let day = rule.next_date;
  while (out.length < count) {
    if (rule.end_date && day > rule.end_date) break;
    out.push(day);
    day = addPeriod(day, rule.frequency, rule.interval);
  }
  return out;
}

export function occurrencesBetween(rule: RuleLike, from: string, to: string, guard = 500): string[] {
  if (!rule.active) return [];
  const out: string[] = [];
  let day = rule.next_date;
  for (let i = 0; i < guard && day < to; i++) {
    if (rule.end_date && day > rule.end_date) break;
    if (day >= from) out.push(day);
    const next = addPeriod(day, rule.frequency, rule.interval);
    if (next <= day) break;
    day = next;
  }
  return out;
}

export function dueOccurrences(rule: RuleLike, today: string): string[] {
  if (!rule.active) return [];
  const out: string[] = [];
  let day = rule.next_date;
  for (let guard = 0; guard < 1000 && day <= today; guard++) {
    if (rule.end_date && day > rule.end_date) break;
    out.push(day);
    day = addPeriod(day, rule.frequency, rule.interval);
  }
  return out;
}

export const DEFAULT_WAIT_DAYS = 7;

export const CLAIM_LEAD_DAYS = 3;

export function ruleWaitDays(rule: Pick<RecurringRule, "wait_days">, waitDefault: number): number {
  if (!(waitDefault > 0)) return 0;
  const d = rule.wait_days ?? waitDefault;
  return Number.isFinite(d) && d >= 1 ? Math.floor(d) : Math.floor(waitDefault);
}

export function claimDeadline(occurrence: string, wait: number): string {
  return addPeriod(occurrence, "daily", wait);
}

export function isOwed(occurrence: string, today: string, wait: number): boolean {
  return wait <= 0 ? occurrence <= today : claimDeadline(occurrence, wait) < today;
}

export function overdueOccurrences(rule: RuleLike & Pick<RecurringRule, "wait_days">, today: string, waitDefault = 0): string[] {
  const wait = ruleWaitDays(rule, waitDefault);
  return dueOccurrences(rule, today).filter((occ) => isOwed(occ, today, wait));
}

export function waitingOccurrences(rule: RuleLike & Pick<RecurringRule, "wait_days">, today: string, waitDefault = 0): string[] {
  const wait = ruleWaitDays(rule, waitDefault);
  return wait <= 0 ? [] : dueOccurrences(rule, today).filter((occ) => !isOwed(occ, today, wait));
}

export type PlannedKind = "reminder" | "due" | "late";
export interface PlannedNotification { rule_id: string; occurrence: string; fire_day: string; kind: PlannedKind }

export function plannedNotifications(rules: RecurringRule[], today: string, horizonDays = 60, waitDefault = 0): PlannedNotification[] {
  const horizon = addPeriod(today, "daily", horizonDays);
  const out: PlannedNotification[] = [];
  for (const r of rules) {
    if (!r.notify || !r.active || r.deleted) continue;
    const wait = ruleWaitDays(r, waitDefault);
    for (const occ of upcomingOccurrences(r, 24)) {
      if (occ > horizon) break;
      if (r.notify_days_before > 0) {
        const fire = addPeriod(occ, "daily", -r.notify_days_before);
        if (fire >= today) out.push({ rule_id: r.id, occurrence: occ, fire_day: fire, kind: "reminder" });
      }
      const day = wait > 0 ? addPeriod(claimDeadline(occ, wait), "daily", 1) : occ;
      if (day >= today && day <= horizon) out.push({ rule_id: r.id, occurrence: occ, fire_day: day, kind: wait > 0 ? "late" : "due" });
    }
  }
  return out.sort((a, b) => a.fire_day.localeCompare(b.fire_day) || a.occurrence.localeCompare(b.occurrence));
}

export function occurrenceTimestamp(day: string, timeOfDay: string, offsetMinutes = -new Date().getTimezoneOffset()): string {
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const a = Math.abs(offsetMinutes);
  const hh = String(Math.floor(a / 60)).padStart(2, "0"), mm = String(a % 60).padStart(2, "0");
  return `${day}T${/^\d{2}:\d{2}$/.test(timeOfDay) ? timeOfDay : "09:00"}:00${sign}${hh}:${mm}`;
}

export function advanceRule(db: SqlDriver, rule: RecurringRule, throughDay: string): RecurringRule {
  let next = rule.next_date;
  while (next <= throughDay) next = addPeriod(next, rule.frequency, rule.interval);
  return save(db, "recurring_rules", { ...rule, next_date: next });
}

export function postOccurrence(db: SqlDriver, rule: RecurringRule, day: string) {
  return createTransaction(db, {
    account_id: rule.account_id, date: occurrenceTimestamp(day, rule.time_of_day), amount_minor: rule.amount_minor,
    category_id: rule.category_id, payee: rule.payee, notes: rule.notes, tag_ids: rule.tag_ids, recurring_id: rule.id,
  });
}

export function occurrencesPerYear(freq: Frequency, interval: number): number {
  const per = freq === "daily" ? 365 : freq === "weekly" ? 365 / 7 : freq === "monthly" ? 12 : 1;
  return per / Math.max(1, interval);
}

export function yearlyAmountMinor(rule: Pick<RecurringRule, "amount_minor" | "frequency" | "interval">): number {
  return Math.round(rule.amount_minor * occurrencesPerYear(rule.frequency, rule.interval));
}

export interface DueRule { rule: RecurringRule; days: string[] }

export function dueManualRules(db: SqlDriver, today: string, waitDefault = 0): DueRule[] {
  const out: DueRule[] = [];
  for (const rule of listRows(db, "recurring_rules", "deleted=0 AND active=1 AND auto_post=0", [], "next_date") as RecurringRule[]) {
    const days = overdueOccurrences(rule, today, waitDefault);
    if (days.length) out.push({ rule, days });
  }
  return out;
}

export function waitingRules(db: SqlDriver, today: string, waitDefault = 0): DueRule[] {
  const out: DueRule[] = [];
  for (const rule of listRows(db, "recurring_rules", "deleted=0 AND active=1", [], "next_date") as RecurringRule[]) {
    const days = waitingOccurrences(rule, today, waitDefault);
    if (days.length) out.push({ rule, days });
  }
  return out;
}

export interface AutoPosted { rule: RecurringRule; days: string[]; waited: boolean }

export function postDueRecurring(db: SqlDriver, today: string, waitDefault = 0): AutoPosted[] {
  const out: AutoPosted[] = [];
  db.transaction(() => {
    for (const rule of listRows(db, "recurring_rules", "deleted=0 AND active=1 AND auto_post=1") as RecurringRule[]) {
      const days = overdueOccurrences(rule, today, waitDefault);
      if (!days.length) continue;
      for (const d of days) postOccurrence(db, rule, d);
      advanceRule(db, rule, days[days.length - 1]!);
      out.push({ rule, days, waited: ruleWaitDays(rule, waitDefault) > 0 });
    }
  });
  return out;
}

export function budgetPeriod(day: string, startDay = 1): { start: string; end: string } {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const clampStart = (yy: number, mi: number) => {
    const last = new Date(Date.UTC(yy, mi + 1, 0)).getUTCDate();
    const dt = new Date(Date.UTC(yy, mi, Math.min(startDay, last)));
    return dt.toISOString().slice(0, 10);
  };
  const thisMonth = clampStart(y, m - 1);
  const start = day >= thisMonth ? thisMonth : clampStart(y, m - 2);
  const [sy, sm] = start.split("-").map(Number) as [number, number];
  const end = clampStart(sy, sm);
  return { start, end };
}

export interface CalendarPayment {
  day: string;
  rule: RecurringRule;
  currency: string;
  amount_minor: number;
  status: "paid" | "late" | "expected";
  transaction_id: string | null;
}

export function recurringCalendar(db: SqlDriver, o: { from: string; to: string; today: string }): CalendarPayment[] {
  const rules = new Map((listRows(db, "recurring_rules", "1=1") as RecurringRule[]).map((r) => [r.id, r]));
  const currency = new Map(listRows(db, "accounts", "1=1").map((a) => [a.id, a.currency]));
  const out: CalendarPayment[] = [];
  const paid = db.all<{ id: string; day: string; amount_minor: number; recurring_id: string; account_id: string }>(
    `SELECT id, substr(date,1,10) AS day, amount_minor, recurring_id, account_id FROM transactions
     WHERE deleted=0 AND recurring_id IS NOT NULL AND substr(date,1,10)>=? AND substr(date,1,10)<?`, [o.from, o.to]);
  for (const t of paid) {
    const rule = rules.get(t.recurring_id);
    if (rule) out.push({ day: t.day, rule, currency: currency.get(t.account_id) ?? "", amount_minor: t.amount_minor, status: "paid", transaction_id: t.id });
  }
  for (const rule of rules.values()) {
    if (rule.deleted) continue;
    for (const day of occurrencesBetween(rule, o.from, o.to)) {
      out.push({ day, rule, currency: currency.get(rule.account_id) ?? "", amount_minor: rule.amount_minor, status: day < o.today ? "late" : "expected", transaction_id: null });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.amount_minor - b.amount_minor);
}
