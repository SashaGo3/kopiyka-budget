import type { Account } from "./models";
import { addPeriod } from "./recurring";

export interface DepositTerms {
  rate_pct: number;
  ends: string | null;
  remind_days?: number;
}

export const DEPOSIT_REMIND_DAYS = 7;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function depositOf(a: Pick<Account, "deposit"> | null | undefined): DepositTerms | null {
  if (!a?.deposit) return null;
  try {
    const v = JSON.parse(a.deposit) as Partial<DepositTerms>;
    const rate = Number(v.rate_pct);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) return null;
    const remind = Number.isInteger(v.remind_days) && v.remind_days! >= 0 && v.remind_days! <= 60 ? v.remind_days : undefined;
    return { rate_pct: rate, ends: typeof v.ends === "string" && DAY.test(v.ends) ? v.ends : null, ...(remind !== undefined ? { remind_days: remind } : {}) };
  } catch { return null; }
}

export function depositToStore(t: DepositTerms | null): string | null {
  return t ? JSON.stringify(depositOf({ deposit: JSON.stringify(t) })) : null;
}

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function depositDaysLeft(t: DepositTerms, today: string): number | null {
  return t.ends ? days(today, t.ends) : null;
}

export function depositInterest(balanceMinor: number, t: DepositTerms, today: string): number {
  const left = t.ends ? days(today, t.ends) : 365;
  const span = left > 0 ? left : 365;
  return Math.round((balanceMinor * t.rate_pct * span) / 100 / 365);
}

export function depositIn(balanceMinor: number, ratePct: number, years: number): number {
  return Math.round(balanceMinor * Math.pow(1 + ratePct / 100, years));
}

export interface PlannedDepositNotification { account_id: string; fire_day: string; kind: "soon" | "ends" }

export function plannedDepositNotifications(accounts: Account[], today: string, horizonDays = 60): PlannedDepositNotification[] {
  const horizon = addPeriod(today, "daily", horizonDays);
  const out: PlannedDepositNotification[] = [];
  for (const a of accounts) {
    const t = depositOf(a);
    if (a.deleted || a.archived || !t?.ends || t.ends < today || t.ends > horizon) continue;
    const before = t.remind_days ?? DEPOSIT_REMIND_DAYS;
    const soon = addPeriod(t.ends, "daily", -before);
    if (before > 0 && soon >= today) out.push({ account_id: a.id, fire_day: soon, kind: "soon" });
    out.push({ account_id: a.id, fire_day: t.ends, kind: "ends" });
  }
  return out.sort((a, b) => a.fire_day.localeCompare(b.fire_day) || a.account_id.localeCompare(b.account_id));
}

export interface DepositPlan { balance_minor: number; rate_pct: number; months: number; monthly_minor: number; compound: boolean }
export interface DepositPath { values: number[]; paid: number[]; interest_minor: number }

export function depositPath(p: DepositPlan): DepositPath {
  const months = Math.max(1, Math.min(600, Math.round(p.months)));
  const r = Math.max(0, p.rate_pct) / 100 / 12;
  const values = [p.balance_minor], paid = [p.balance_minor];
  let value = p.balance_minor, principal = p.balance_minor, accrued = 0;
  for (let k = 1; k <= months; k++) {
    if (p.compound) value = value * (1 + r) + p.monthly_minor;
    else { accrued += principal * r; principal += p.monthly_minor; value = principal + accrued; }
    values.push(Math.round(value));
    paid.push(p.balance_minor + p.monthly_minor * k);
  }
  return { values, paid, interest_minor: values[months]! - paid[months]! };
}

export function depositMonthsLeft(t: DepositTerms, today: string): number | null {
  const d = depositDaysLeft(t, today);
  return d !== null && d > 0 ? Math.max(1, Math.round(d / 30.44)) : null;
}

export interface DepositStats { per_day_minor: number; per_month_minor: number; yearly_pct: number; double_years: number | null }

export function depositStats(balanceMinor: number, ratePct: number, compound: boolean): DepositStats {
  const r = Math.max(0, ratePct) / 100;
  const yearly = compound ? Math.pow(1 + r / 12, 12) - 1 : r;
  return {
    per_day_minor: Math.round((balanceMinor * r) / 365),
    per_month_minor: Math.round((balanceMinor * r) / 12),
    yearly_pct: yearly * 100,
    double_years: r > 0 ? (compound ? Math.log(2) / Math.log(1 + yearly) : 1 / r) : null,
  };
}

export function afterTax(interestMinor: number, taxPct: number): number {
  return Math.round(interestMinor * (1 - Math.max(0, Math.min(100, taxPct)) / 100));
}
