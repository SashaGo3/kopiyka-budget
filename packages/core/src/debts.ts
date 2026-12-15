import type { SqlDriver } from "./db";
import type { Debt, ShareItem } from "./models";
import { createDebt, createTransaction, getRow, listRows, save } from "./repo";
import { addPeriod } from "./recurring";

export const SELF = "me";

const ORDER_BY = "settled_date IS NULL DESC, due_date IS NULL, due_date, opened_date DESC";

export function listDebts(db: SqlDriver, opts: { settled?: boolean } = {}): Debt[] {
  const state = opts.settled === false ? " AND settled_date IS NULL" : opts.settled === true ? " AND settled_date IS NOT NULL" : "";
  return listRows(db, "debts", `deleted=0 AND other_id IS NULL${state}`, [], ORDER_BY);
}

export function listBetween(db: SqlDriver): Debt[] {
  return listRows(db, "debts", "deleted=0 AND other_id IS NOT NULL", [], "opened_date, rowid");
}

export function debtSides(d: Pick<Debt, "direction" | "person_id" | "other_id">): { debtor: string; creditor: string } {
  const them = d.person_id ?? "";
  const us = d.other_id ?? SELF;
  return d.direction === "owed_to_me" ? { debtor: them, creditor: us } : { debtor: us, creditor: them };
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

export function debtLeft(db: SqlDriver, debt: Debt): number {
  if (debt.settled_date || debt.deleted) return 0;
  return Math.max(0, debt.amount_minor - debtPaid(db, debt));
}

export interface DebtTotal { currency: string; owed_to_me_minor: number; i_owe_minor: number }

export function debtTotals(debts: Debt[]): DebtTotal[] {
  const byCurrency = new Map<string, DebtTotal>();
  for (const d of debts) {
    if (d.settled_date || d.other_id) continue;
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
    const left = debtLeft(db, debt);
    if (o.writeTransaction && debt.account_id && left > 0 && !debt.other_id) {
      const tx = createTransaction(db, {
        account_id: debt.account_id,
        date: o.dateIso ?? `${o.day}T12:00:00Z`,
        amount_minor: debt.direction === "owed_to_me" ? left : -left,
        payee: debt.person, notes: debt.notes, source: "debt", debt_id: debt.id,
        category_id: debt.direction === "i_owe" ? debt.category_id ?? null : null,
      });
      transactionId = tx.id;
    }
    return save(db, "debts", { ...debt, settled_date: o.day, transaction_id: transactionId });
  });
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

export interface Allocation { parts: { id: string; amount_minor: number }[]; rest: number }

export function allocate(open: { id: string; left: number }[], amount: number): Allocation {
  let rest = Math.max(0, Math.trunc(amount));
  const parts: Allocation["parts"] = [];
  for (const o of open) {
    if (rest <= 0) break;
    if (o.left <= 0) continue;
    const take = Math.min(o.left, rest);
    parts.push({ id: o.id, amount_minor: take });
    rest -= take;
  }
  return { parts, rest };
}

export function openWith(db: SqlDriver, personId: string, currency: string, direction: Debt["direction"]): (Debt & { left: number })[] {
  return listRows(db, "debts", "deleted=0 AND other_id IS NULL AND settled_date IS NULL AND person_id=? AND currency=? AND direction=?",
    [personId, currency, direction], "opened_date, rowid")
    .map((d) => ({ ...d, left: debtLeft(db, d) })).filter((d) => d.left > 0);
}

export interface Payment { personId: string; name: string; currency: string; amount_minor: number; theyPaid: boolean; accountId: string; date: string; day: string; repayRest: (rest: number) => void }

export function payDebts(db: SqlDriver, p: Payment): number {
  return db.transaction(() => {
    const open = openWith(db, p.personId, p.currency, p.theyPaid ? "owed_to_me" : "i_owe");
    const { parts, rest } = allocate(open.map((d) => ({ id: d.id, left: d.left })), p.amount_minor);
    for (const part of parts) {
      const d = open.find((x) => x.id === part.id)!;
      createTransaction(db, {
        account_id: p.accountId, date: p.date, payee: p.name, notes: d.notes, source: "debt", debt_id: d.id,
        amount_minor: p.theyPaid ? part.amount_minor : -part.amount_minor,
        category_id: p.theyPaid ? null : d.category_id ?? null,
      });
      settleIfPaid(db, d.id, p.day);
    }
    if (rest > 0) p.repayRest(rest);
    return parts.length;
  });
}

export interface PairBalance { debtor: string; creditor: string; currency: string; owed_minor: number }

export function pairBalances(debts: Debt[]): PairBalance[] {
  const net = new Map<string, number>();
  for (const d of debts) {
    if (d.deleted || d.settled_date || !d.other_id) continue;
    const { debtor, creditor } = debtSides(d);
    const [a, b] = debtor < creditor ? [debtor, creditor] : [creditor, debtor];
    const k = `${a}|${b}|${d.currency}`;
    net.set(k, (net.get(k) ?? 0) + (debtor === a ? d.amount_minor : -d.amount_minor));
  }
  const out: PairBalance[] = [];
  for (const [k, v] of net) {
    if (!v) continue;
    const [a, b, currency] = k.split("|") as [string, string, string];
    out.push(v > 0 ? { debtor: a, creditor: b, currency, owed_minor: v } : { debtor: b, creditor: a, currency, owed_minor: -v });
  }
  return out.sort((x, y) => x.currency.localeCompare(y.currency) || y.owed_minor - x.owed_minor);
}

export function settleUpPlan(balances: PairBalance[]): PairBalance[] {
  const out: PairBalance[] = [];
  for (const currency of [...new Set(balances.map((b) => b.currency))]) {
    const net = new Map<string, number>();
    for (const b of balances.filter((x) => x.currency === currency)) {
      net.set(b.debtor, (net.get(b.debtor) ?? 0) - b.owed_minor);
      net.set(b.creditor, (net.get(b.creditor) ?? 0) + b.owed_minor);
    }
    const owers = [...net].filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v })).sort((a, b) => b.v - a.v);
    const owed = [...net].filter(([, v]) => v > 0).map(([id, v]) => ({ id, v })).sort((a, b) => b.v - a.v);
    let i = 0, j = 0;
    while (i < owers.length && j < owed.length) {
      const pay = Math.min(owers[i]!.v, owed[j]!.v);
      out.push({ debtor: owers[i]!.id, creditor: owed[j]!.id, currency, owed_minor: pay });
      owers[i]!.v -= pay; owed[j]!.v -= pay;
      if (!owers[i]!.v) i++;
      if (!owed[j]!.v) j++;
    }
  }
  return out;
}

export interface OweLine { debtor: string; creditor: string; amount_minor: number; currency: string; day: string; note?: string | null; items?: ShareItem[]; share_of?: string | null; category_id?: string | null; bill_id?: string | null; names: Map<string, string> }

export function recordOwe(db: SqlDriver, o: OweLine): Debt | null {
  if (o.debtor === o.creditor || o.amount_minor <= 0) return null;
  const withMe = o.debtor === SELF || o.creditor === SELF;
  const person = withMe ? (o.debtor === SELF ? o.creditor : o.debtor) : o.debtor;
  const other = withMe ? null : o.creditor;
  const direction: Debt["direction"] = withMe ? (o.creditor === SELF ? "owed_to_me" : "i_owe") : "owed_to_me";
  return createDebt(db, {
    person: o.names.get(person) ?? "", person_id: person, other_id: other, direction,
    amount_minor: o.amount_minor, currency: o.currency, opened_date: o.day, notes: o.note?.trim() || null, notify: 0,
    items: o.items?.length ? JSON.stringify(o.items) : null, share_of: o.share_of ?? null, category_id: o.category_id ?? null, bill_id: o.bill_id ?? null,
  });
}

export interface PlannedDebtNotification { debt_id: string; fire_day: string; kind: "reminder" | "due" }

export function plannedDebtNotifications(debts: Debt[], today: string, horizonDays = 60): PlannedDebtNotification[] {
  const horizon = addPeriod(today, "daily", horizonDays);
  const out: PlannedDebtNotification[] = [];
  for (const d of debts) {
    if (!d.notify || d.deleted || d.settled_date || !d.due_date || d.other_id) continue;
    if (d.due_date < today || d.due_date > horizon) continue;
    const reminder = addPeriod(d.due_date, "daily", -1);
    if (reminder >= today) out.push({ debt_id: d.id, fire_day: reminder, kind: "reminder" });
    out.push({ debt_id: d.id, fire_day: d.due_date, kind: "due" });
  }
  return out.sort((a, b) => a.fire_day.localeCompare(b.fire_day) || a.debt_id.localeCompare(b.debt_id));
}
