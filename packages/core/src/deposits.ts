/**
 * Deposits: money put away at a bank for a fixed term at a fixed rate.
 *
 * A deposit is an account (type "deposit"), so its money is counted wherever an account's is, and
 * putting money on it is a transfer like any other. What makes it a deposit is its terms, kept on
 * the account as JSON (`accounts.deposit`, v28): the yearly rate and the day the term ends. The
 * terms are a fact about the account, not a preference, so they travel with it in backups and to
 * the other device; a backup from before v28 has no column and leaves the phone's terms alone.
 *
 * What it earns is worked out, never written: a forecast reads money, it does not make any (DATA.md
 * rule 22). The bank pays the interest; when it arrives it is income like any other.
 */
import type { Account } from "./models";
import { addPeriod } from "./recurring";

export interface DepositTerms {
  /** Yearly interest, in percent ("5.5" is 5.5 %). */
  rate_pct: number;
  /** The last day of the term, YYYY-MM-DD; null for one with no end (a savings deposit). */
  ends: string | null;
  /** How many days before the end to be reminded; absent is `DEPOSIT_REMIND_DAYS`. 0 is on the day only. */
  remind_days?: number;
}

export const DEPOSIT_REMIND_DAYS = 7;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An account's deposit terms, read safely; null when it has none or they make no sense. */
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

/** `DepositTerms` as the column stores it. */
export function depositToStore(t: DepositTerms | null): string | null {
  return t ? JSON.stringify(depositOf({ deposit: JSON.stringify(t) })) : null;
}

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Days from `today` to the end of the term (0 on the day itself, negative once it has passed); null with no end. */
export function depositDaysLeft(t: DepositTerms, today: string): number | null {
  return t.ends ? days(today, t.ends) : null;
}

/**
 * What `balance` earns from `today` to the end of the term, at simple interest — how a term deposit
 * pays. With no end, or an end already passed, a year's interest.
 */
export function depositInterest(balanceMinor: number, t: DepositTerms, today: string): number {
  const left = t.ends ? days(today, t.ends) : 365;
  const span = left > 0 ? left : 365;
  return Math.round((balanceMinor * t.rate_pct * span) / 100 / 365);
}

/** What `balance` grows to in `years`, renewed at the same rate every year (yearly compounding). */
export function depositIn(balanceMinor: number, ratePct: number, years: number): number {
  return Math.round(balanceMinor * Math.pow(1 + ratePct / 100, years));
}

export interface PlannedDepositNotification { account_id: string; fire_day: string; kind: "soon" | "ends" }

/**
 * The reminders a deposit's end needs: some days before (to decide whether to renew it) and on the
 * day itself, within `horizonDays`. Archived and deleted accounts, and terms with no end, get none.
 */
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
