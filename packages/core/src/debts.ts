import type { SqlDriver } from "./db";
import type { Debt } from "./models";
import { createTransaction, getRow, listRows, save } from "./repo";
import { addPeriod } from "./recurring";

const ORDER_BY = "settled_date IS NULL DESC, due_date IS NULL, due_date, opened_date DESC";

export function listDebts(db: SqlDriver, opts: { settled?: boolean } = {}): Debt[] {
  const where = opts.settled === false ? "deleted=0 AND settled_date IS NULL"
    : opts.settled === true ? "deleted=0 AND settled_date IS NOT NULL"
    : "deleted=0";
  return listRows(db, "debts", where, [], ORDER_BY);
}

export interface DebtTotal { currency: string; owed_to_me_minor: number; i_owe_minor: number }

export function debtTotals(debts: Debt[]): DebtTotal[] {
  const byCurrency = new Map<string, DebtTotal>();
  for (const d of debts) {
    if (d.settled_date) continue;
    const e = byCurrency.get(d.currency) ?? { currency: d.currency, owed_to_me_minor: 0, i_owe_minor: 0 };
    if (d.direction === "owed_to_me") e.owed_to_me_minor += d.amount_minor; else e.i_owe_minor += d.amount_minor;
    byCurrency.set(d.currency, e);
  }
  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export function isOverdue(d: Debt, today: string): boolean {
  return !d.settled_date && !!d.due_date && d.due_date < today;
}

export function settleDebt(db: SqlDriver, id: string, o: { day: string; dateIso?: string; writeTransaction?: boolean }): Debt | null {
  const debt = getRow(db, "debts", id);
  if (!debt || debt.deleted || debt.settled_date) return null;
  return db.transaction(() => {
    let transactionId = debt.transaction_id;
    const left = debt.amount_minor - debtPaid(db, debt);
    if (o.writeTransaction && debt.account_id && left > 0) {
      const tx = createTransaction(db, {
        account_id: debt.account_id,
        date: o.dateIso ?? `${o.day}T12:00:00Z`,
        amount_minor: debt.direction === "owed_to_me" ? left : -left,
        payee: debt.person, notes: debt.notes, source: "debt", debt_id: debt.id,
      });
      transactionId = tx.id;
    }
    return save(db, "debts", { ...debt, settled_date: o.day, transaction_id: transactionId });
  });
}

export function debtPaid(db: SqlDriver, debt: Debt): number {
  const rows = db.all<{ amount_minor: number; currency: string; entered_amount_minor: number | null; entered_currency: string | null }>(
    `SELECT t.amount_minor, a.currency, t.entered_amount_minor, t.entered_currency FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.debt_id=?`, [debt.id]);
  const sign = debt.direction === "i_owe" ? -1 : 1;
  let paid = 0;
  for (const r of rows) {
    const minor = r.currency === debt.currency ? r.amount_minor : r.entered_currency === debt.currency && r.entered_amount_minor != null ? r.entered_amount_minor : null;
    if (minor != null && minor * sign > 0) paid += minor * sign;
  }
  return paid;
}

export function debtChoices(db: SqlDriver, keep?: string | null): Debt[] {
  return listDebts(db).filter((d) => !d.settled_date || d.id === keep);
}

export function settleIfPaid(db: SqlDriver, id: string, day: string): boolean {
  const debt = getRow(db, "debts", id);
  if (!debt || debt.deleted || debt.settled_date || debtPaid(db, debt) < debt.amount_minor) return false;
  save(db, "debts", { ...debt, settled_date: day });
  return true;
}

export interface PlannedDebtNotification { debt_id: string; fire_day: string; kind: "reminder" | "due" }

export function plannedDebtNotifications(debts: Debt[], today: string, horizonDays = 60): PlannedDebtNotification[] {
  const horizon = addPeriod(today, "daily", horizonDays);
  const out: PlannedDebtNotification[] = [];
  for (const d of debts) {
    if (!d.notify || d.deleted || d.settled_date || !d.due_date) continue;
    if (d.due_date < today || d.due_date > horizon) continue;
    const reminder = addPeriod(d.due_date, "daily", -1);
    if (reminder >= today) out.push({ debt_id: d.id, fire_day: reminder, kind: "reminder" });
    out.push({ debt_id: d.id, fire_day: d.due_date, kind: "due" });
  }
  return out.sort((a, b) => a.fire_day.localeCompare(b.fire_day) || a.debt_id.localeCompare(b.debt_id));
}
