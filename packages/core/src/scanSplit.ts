import type { SqlDriver } from "./db";
import type { Transaction } from "./models";
import { createTransaction, getRow, jsonIds, listRows, save } from "./repo";
import { itemsToStore } from "./people";
import { receiptItems } from "./receipt";
import { receiptSave } from "./receiptEntry";
import { shareEntered, splitAmounts } from "./split";
import { tripTagIds } from "./trips";

export interface ScanLine { name: string; price: number }
export interface ScanGroup { category_id: string | null; amount_minor: number; lines: ScanLine[]; tag_ids?: string[] }
export interface ScanResult { category_id: string | null; basis?: number; lines: ScanLine[]; tag_ids?: string[]; currency?: string | null; parts: ScanGroup[] }

export function splitByReceipt(db: SqlDriver, id: string, r: ScanResult, photo: string | null): string[] {
  const tx = getRow(db, "transactions", id);
  if (!tx || tx.deleted || tx.amount_minor >= 0) return [id];
  const accountCurrency = getRow(db, "accounts", tx.account_id)?.currency ?? "";
  const total = Math.abs(tx.amount_minor);
  const plan = receiptSave({ category_id: r.category_id, basis: r.basis }, r.parts, total, tx.category_id);
  const minors = splitAmounts(total, plan.parts.map((x) => x.amount_minor)) ?? [total];
  const parts = minors.length > 1 ? plan.parts : [];
  const entered = tx.entered_amount_minor ? shareEntered(tx.entered_amount_minor, minors) : null;
  const itemsFor = (lines: ScanLine[], minor: number) => itemsToStore(receiptItems({ total: 0, currency: r.currency ?? null, items: lines }, accountCurrency, minor));
  const own = jsonIds(tx.tag_ids);
  const trips = new Set(tripTagIds(db));
  const carried = own.filter((t) => trips.has(t));
  const tags = (extra: string[] | undefined, base: string[]) => JSON.stringify([...new Set([...base, ...(extra ?? [])])]);
  const money = (i: number) => ({
    amount_minor: -minors[i]!,
    ...(entered ? { entered_amount_minor: entered[i]!, entered_currency: tx.entered_currency, exchange_rate: tx.exchange_rate } : {}),
  });
  const kept = photo ?? tx.photo;
  const first = save(db, "transactions", {
    ...tx, ...money(0), category_id: plan.category_id ?? tx.category_id, items: itemsFor(r.lines, minors[0]!), photo: kept, tag_ids: tags(r.tag_ids, own),
  } as Transaction);
  const ids = [first.id];
  parts.forEach((part, k) => {
    const group = r.parts.find((g) => g.category_id === part.category_id);
    const row = createTransaction(db, {
      account_id: tx.account_id, date: tx.date, payee: tx.payee, notes: tx.notes, bank_note: tx.bank_note ?? null, pending: tx.pending,
      lat: tx.lat, lon: tx.lon, place: tx.place, photo: kept, source: tx.source ?? null, ...money(k + 1),
      category_id: part.category_id, tag_ids: tags(group?.tag_ids, carried), items: itemsFor(group?.lines ?? [], minors[k + 1]!), split_of: first.id,
    });
    ids.push(row.id);
  });
  return ids;
}

export function splitGroup(db: SqlDriver, id: string): Transaction[] {
  const tx = getRow(db, "transactions", id);
  if (!tx || tx.deleted) return [];
  const root = tx.split_of ?? tx.id;
  const rows = listRows(db, "transactions", "deleted=0 AND person_id IS NULL AND transfer_id IS NULL AND (id=? OR split_of=?)", [root, root], "rowid");
  return rows.some((r) => r.id === id) ? rows : [tx];
}

export function wholeEntry(group: Transaction[]): Transaction | null {
  const [first, ...rest] = group;
  if (!first) return null;
  if (!rest.length) return first;
  const sum = (f: (r: Transaction) => number) => group.reduce((a, r) => a + f(r), 0);
  const sameOriginal = group.every((r) => r.entered_currency && r.entered_currency === first.entered_currency && r.entered_amount_minor);
  return {
    ...first, amount_minor: sum((r) => r.amount_minor),
    ...(sameOriginal ? { entered_amount_minor: sum((r) => r.entered_amount_minor ?? 0) } : { entered_amount_minor: null, entered_currency: null, exchange_rate: null }),
  };
}

export function receiptParts(db: SqlDriver, id: string): string[] {
  const group = splitGroup(db, id);
  if (group.length > 1) return group.map((r) => r.id);
  const tx = group[0];
  if (!tx?.photo) return [id];
  const rows = db.all<{ id: string }>(
    "SELECT id FROM transactions WHERE deleted=0 AND photo=? AND person_id IS NULL AND transfer_id IS NULL AND account_id=? ORDER BY rowid", [tx.photo, tx.account_id]);
  const ids = rows.map((x) => x.id);
  return ids.includes(id) ? ids : [id];
}
