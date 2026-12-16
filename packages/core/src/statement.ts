import type { SqlDriver } from "./db";
import type { Debt, ShareItem, Transaction } from "./models";
import { getRow, jsonIds, listRows } from "./repo";
import { SELF, debtLeft, debtSides, settleUpPlan, type PairBalance } from "./debts";
import { REPAY_SOURCE, coveredRows, shareItems } from "./people";
import { splitGroup } from "./scanSplit";

export interface BillPart { who: string; amount_minor: number; open_minor: number; items: ShareItem[]; rest_minor: number }

export interface StatementBill {
  key: string;
  day: string;
  title: string;
  currency: string;
  payer: string;
  total_minor: number;
  parts: BillPart[];
  purchase_id: string | null;
}

const itemsSum = (items: ShareItem[]) => items.reduce((a, it) => a + it.amount_minor, 0);

function part(who: string, amount: number, open: number, items: ShareItem[]): BillPart {
  return { who, amount_minor: amount, open_minor: Math.max(0, Math.min(open, amount)), items, rest_minor: Math.max(0, amount - itemsSum(items)) };
}

function currencyOf(db: SqlDriver, accountId: string): string {
  return db.get<{ currency: string }>("SELECT currency FROM accounts WHERE id=?", [accountId])?.currency ?? "";
}

function firstLine(s: string | null | undefined): string {
  return s?.trim().split("\n")[0]?.trim() ?? "";
}

export function friendShares(db: SqlDriver, purchaseId: string): Transaction[] {
  return listRows(db, "transactions", "deleted=0 AND share_of=? AND person_id IS NOT NULL AND amount_minor < 0 AND COALESCE(source, '')<>?", [purchaseId, REPAY_SOURCE], "rowid");
}

export const FRIEND_SHARE = (t: string) => `(${t}.person_id IS NOT NULL AND ${t}.share_of IS NOT NULL AND ${t}.amount_minor < 0 AND COALESCE(${t}.source, '')<>'${REPAY_SOURCE}')`;

export const NOT_FOLDED_SHARE = `NOT (${FRIEND_SHARE("t")} AND EXISTS (SELECT 1 FROM transactions fp WHERE fp.id=t.share_of AND fp.deleted=0))`;

export const FRIENDS_OF_ROW = `(SELECT COALESCE(SUM(-fs.amount_minor), 0) FROM transactions fs WHERE fs.share_of=t.id AND fs.deleted=0 AND ${FRIEND_SHARE("fs")}) AS friends_minor,
  (SELECT GROUP_CONCAT(fs.person_id, ',') FROM transactions fs WHERE fs.share_of=t.id AND fs.deleted=0 AND ${FRIEND_SHARE("fs")}) AS friends_ids`;

export function billMinor(row: { amount_minor: number; friends_minor?: number | null }): number {
  return row.amount_minor - (row.friends_minor ?? 0);
}

export function isFriendShare(row: Pick<Transaction, "person_id" | "share_of" | "amount_minor" | "source">): boolean {
  return !!row.person_id && !!row.share_of && row.amount_minor < 0 && row.source !== REPAY_SOURCE;
}

export function entryRoot(db: SqlDriver, id: string): string {
  const row = getRow(db, "transactions", id);
  if (!row || !isFriendShare(row)) return id;
  const purchase = getRow(db, "transactions", row.share_of!);
  return purchase && !purchase.deleted ? purchase.id : id;
}

export function purchaseBill(db: SqlDriver, purchaseId: string): StatementBill | null {
  const purchase = getRow(db, "transactions", purchaseId);
  if (!purchase || purchase.deleted || purchase.person_id) return null;
  const shares = friendShares(db, purchaseId);
  const currency = currencyOf(db, purchase.account_id);
  const group = splitGroup(db, purchaseId);
  const mine = group.reduce((a, r) => a + Math.abs(r.amount_minor), 0);
  const mineItems = group.flatMap((r) => shareItems(r.items));
  const covered = new Map<string, Map<string, number>>();
  const coverOf = (personId: string) => {
    if (!covered.has(personId)) covered.set(personId, coveredRows(db, personId, currency));
    return covered.get(personId)!;
  };
  const parts = [
    part(SELF, mine, 0, mineItems),
    ...shares.map((s) => part(s.person_id!, -s.amount_minor, -s.amount_minor - (coverOf(s.person_id!).get(s.id) ?? 0), shareItems(s.items))),
  ];
  return {
    key: purchase.id, day: purchase.date.slice(0, 10), title: purchase.payee?.trim() || firstLine(purchase.notes) || firstLine(purchase.bank_note),
    currency, payer: SELF, total_minor: parts.reduce((a, p) => a + p.amount_minor, 0), parts, purchase_id: purchase.id,
  };
}

function debtKey(d: Debt): string {
  if (d.bill_id) return `bill:${d.bill_id}`;
  const { creditor } = debtSides(d);
  return d.notes?.trim() ? `old:${d.opened_date}|${d.notes.trim()}|${creditor}|${d.currency}` : `debt:${d.id}`;
}

function debtBills(db: SqlDriver): StatementBill[] {
  const groups = new Map<string, Debt[]>();
  for (const d of listRows(db, "debts", "deleted=0", [], "opened_date, rowid")) {
    const k = debtKey(d);
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  return [...groups].map(([key, debts]) => {
    const first = debts[0]!;
    const payer = debtSides(first).creditor;
    const parts = debts.map((d) => {
      const open = d.settled_date ? 0 : d.other_id ? d.amount_minor : debtLeft(db, d);
      return part(debtSides(d).debtor, d.amount_minor, open, shareItems(d.items));
    });
    return {
      key, day: first.opened_date, title: firstLine(first.notes), currency: first.currency, payer,
      total_minor: parts.reduce((a, p) => a + p.amount_minor, 0), parts, purchase_id: null,
    };
  });
}

function sharedPurchaseIds(db: SqlDriver, people: string[]): string[] {
  if (!people.length) return [];
  return db.all<{ id: string }>(
    `SELECT DISTINCT share_of AS id FROM transactions WHERE deleted=0 AND share_of IS NOT NULL AND amount_minor < 0 AND COALESCE(source, '')<>?
     AND person_id IN (${people.map(() => "?").join(",")})`, [REPAY_SOURCE, ...people]).map((r) => r.id);
}

export interface StatementQuery { people: string[]; from?: string | null; to?: string | null; exclude?: string[] }

export interface Statement { bills: StatementBill[]; included: StatementBill[]; net: PairBalance[] }

export function relevantParts(bill: StatementBill, people: readonly string[]): BillPart[] {
  const chosen = new Set(people);
  return bill.parts.filter((p) => p.who !== bill.payer && (chosen.has(p.who) || (p.who === SELF && chosen.has(bill.payer))));
}

export function statement(db: SqlDriver, q: StatementQuery): Statement {
  const inRange = (b: StatementBill) => (!q.from || b.day >= q.from) && (!q.to || b.day <= q.to);
  const bills = [
    ...sharedPurchaseIds(db, q.people).map((id) => purchaseBill(db, id)).filter((b): b is StatementBill => !!b),
    ...debtBills(db),
  ].map((b) => ({ ...b, parts: [b.parts.find((p) => p.who === b.payer), ...relevantParts(b, q.people)].filter((p): p is BillPart => !!p) }))
    .filter((b) => inRange(b) && b.parts.some((p) => p.who !== b.payer && p.open_minor > 0))
    .sort((a, b) => a.day.localeCompare(b.day) || a.title.localeCompare(b.title));
  const skip = new Set(q.exclude ?? []);
  const included = bills.filter((b) => !skip.has(b.key));
  const owed: PairBalance[] = included.flatMap((b) => b.parts.filter((p) => p.who !== b.payer && p.open_minor > 0)
    .map((p) => ({ debtor: p.who, creditor: b.payer, currency: b.currency, owed_minor: p.open_minor })));
  return { bills, included, net: settleUpPlan(owed) };
}

export interface ShareWords {
  name: (who: string) => string;
  money: (minor: number, currency: string) => string;
  day: (day: string) => string;
  paidBy: (name: string) => string;
  total: (amount: string) => string;
  shared: string;
  settled: string;
  pays: (debtor: string, creditor: string, amount: string) => string;
}

function partLines(bill: StatementBill, p: BillPart, w: ShareWords): string[] {
  const status = p.who !== bill.payer && p.open_minor === 0 ? ` ✅ ${w.settled}` : "";
  return [
    `👤 ${w.name(p.who)} — ${w.money(p.amount_minor, bill.currency)}${status}`,
    ...p.items.map((it) => `   • ${it.name} — ${w.money(it.amount_minor, bill.currency)}`),
    ...(p.items.length && p.rest_minor ? [`   • ${w.shared} — ${w.money(p.rest_minor, bill.currency)}`] : []),
  ];
}

function netLines(net: PairBalance[], w: ShareWords): string[] {
  return net.map((n) => `➡️ ${w.pays(w.name(n.debtor), w.name(n.creditor), w.money(n.owed_minor, n.currency))}`);
}

export function billShareText(bill: StatementBill, w: ShareWords): string {
  const head = [`🧾 ${[bill.title, w.day(bill.day)].filter(Boolean).join(" · ")}`, `${w.total(w.money(bill.total_minor, bill.currency))} · ${w.paidBy(w.name(bill.payer))}`].join("\n");
  const people = bill.parts.map((p) => partLines(bill, p, w).join("\n"));
  const net = settleUpPlan(bill.parts.filter((p) => p.who !== bill.payer && p.open_minor > 0)
    .map((p) => ({ debtor: p.who, creditor: bill.payer, currency: bill.currency, owed_minor: p.open_minor })));
  return [head, ...people, netLines(net, w).join("\n")].filter(Boolean).join("\n\n");
}

export function statementText(title: string, s: Pick<Statement, "included" | "net">, w: ShareWords): string {
  const bills = s.included.map((b) => {
    const who = b.parts.filter((p) => p.who !== b.payer).map((p) => `${w.name(p.who)} ${w.money(p.open_minor || p.amount_minor, b.currency)}`).join(" · ");
    return [`🧾 ${[b.title, w.day(b.day)].filter(Boolean).join(" · ")} — ${w.paidBy(w.name(b.payer))}`, `   ${who}`].join("\n");
  });
  return [`💸 ${title}`, ...bills, netLines(s.net, w).join("\n")].filter(Boolean).join("\n\n");
}

export interface Foldable { id: string; split_of?: string | null; amount_minor: number; friends_minor?: number | null; tag_ids: string }

export function foldSplits<T extends Foldable>(rows: readonly T[]): (T & { parts?: T[] })[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.split_of ?? r.id;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const done = new Set<string>();
  const out: (T & { parts?: T[] })[] = [];
  for (const r of rows) {
    const key = r.split_of ?? r.id;
    const group = groups.get(key)!;
    if (group.length < 2) { out.push(r); continue; }
    if (done.has(key)) continue;
    done.add(key);
    const head = group.find((x) => x.id === key);
    const parts = [...(head ? [head] : []), ...group.filter((x) => x !== head).reverse()];
    const lead = parts[0]!;
    const tags = [...new Set(parts.flatMap((x) => jsonIds(x.tag_ids)))];
    out.push({
      ...lead, parts,
      amount_minor: parts.reduce((a, x) => a + x.amount_minor, 0),
      friends_minor: parts.reduce((a, x) => a + (x.friends_minor ?? 0), 0),
      tag_ids: JSON.stringify(tags),
    });
  }
  return out;
}
