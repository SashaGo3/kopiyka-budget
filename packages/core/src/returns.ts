import type { SqlDriver } from "./db";
import { getRow, save } from "./repo";
import { KopiykaError } from "./errors";
import type { Transaction } from "./models";

export function paidAmountMinor(t: Pick<Transaction, "amount_minor" | "refunded_minor">): number {
  return t.amount_minor - (t.refunded_minor || 0);
}

export function hasReturns(t: Pick<Transaction, "refunded_minor">): boolean {
  return !!t.refunded_minor;
}

export type ReturnCheck =
  | { ok: true; amount_minor: number; refunded_minor: number; paid_minor: number }
  | { ok: false; reason: "not-found" | "transfer" | "zero" | "wrong-direction" | "too-much" };

export function checkReturn(db: SqlDriver, id: string, deltaMinor: number): ReturnCheck {
  const t = getRow(db, "transactions", id);
  if (!t || t.deleted) return { ok: false, reason: "not-found" };
  if (t.transfer_id) return { ok: false, reason: "transfer" };
  if (!deltaMinor) return { ok: false, reason: "zero" };
  if (Math.sign(deltaMinor) === Math.sign(t.amount_minor)) return { ok: false, reason: "wrong-direction" };
  if (Math.abs(deltaMinor) > Math.abs(t.amount_minor)) return { ok: false, reason: "too-much" };
  const amount_minor = t.amount_minor + deltaMinor;
  const refunded_minor = (t.refunded_minor || 0) + deltaMinor;
  return { ok: true, amount_minor, refunded_minor, paid_minor: t.amount_minor - (t.refunded_minor || 0) };
}

export function applyReturn(db: SqlDriver, id: string, deltaMinor: number): Transaction {
  const c = checkReturn(db, id, deltaMinor);
  if (!c.ok) throw new KopiykaError("return_not_possible", `cannot book a return on ${id}: ${c.reason}`, c.reason);
  const t = getRow(db, "transactions", id)!;
  return save(db, "transactions", { ...t, amount_minor: c.amount_minor, refunded_minor: c.refunded_minor });
}

export function clearReturns(db: SqlDriver, id: string): Transaction | null {
  const t = getRow(db, "transactions", id);
  if (!t || t.deleted || !t.refunded_minor) return null;
  return save(db, "transactions", { ...t, amount_minor: paidAmountMinor(t), refunded_minor: 0 });
}
