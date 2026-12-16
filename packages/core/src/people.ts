import type { SqlDriver } from "./db";
import type { Debt, Person, ShareItem, Transaction } from "./models";
import { createTransaction, getRow, listRows, remove, save } from "./repo";
import { debtLeft, debtPaid, listBetween, listDebts } from "./debts";

export const NO_PERSON = "t.person_id IS NULL";

export function listPeople(db: SqlDriver, o: { archived?: boolean } = {}): Person[] {
  return listRows(db, "people", o.archived ? "deleted=0" : "deleted=0 AND archived=0", [], "sort, name COLLATE NOCASE");
}

export function byAmount<T>(list: readonly T[], amount: (x: T) => number): T[] {
  return list.map((x, i) => ({ x, i, a: Math.abs(amount(x)) })).sort((p, q) => q.a - p.a || p.i - q.i).map((e) => e.x);
}

export type ItemOrder = "receipt" | "amount";

export function inOrder<T>(list: readonly T[], order: ItemOrder, amount: (x: T) => number): T[] {
  return order === "amount" ? byAmount(list, amount) : [...list];
}

export function shareItems(json: string | null | undefined): ShareItem[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is ShareItem => !!x && typeof x.name === "string" && Number.isInteger(x.amount_minor) && x.amount_minor > 0)
      .map((x) => ({ name: x.name.trim(), amount_minor: x.amount_minor })).filter((x) => x.name);
  } catch { return []; }
}

export function itemsToStore(items: ShareItem[] | null | undefined): string | null {
  const clean = shareItems(items ? JSON.stringify(items) : null);
  return clean.length ? JSON.stringify(clean) : null;
}

export function divideShares(totalMinor: number, weights: number[]): number[] {
  const total = Math.abs(Math.trunc(totalMinor));
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = w.reduce((a, b) => a + b, 0);
  if (!sum || !w.length) return weights.map(() => 0);
  const out = w.map((x) => Math.floor((total * x) / sum));
  const firstPaid = w.findIndex((x) => x > 0);
  out[firstPaid] = (out[firstPaid] ?? 0) + (total - out.reduce((a, b) => a + b, 0));
  return out;
}

export interface PersonBalance {
  person_id: string;
  currency: string;
  owed_minor: number;
}

export function personBalances(db: SqlDriver, personId?: string): PersonBalance[] {
  const rows = db.all<{ person_id: string; currency: string; s: number }>(
    `SELECT t.person_id, a.currency, SUM(t.amount_minor) AS s FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.person_id IS NOT NULL${personId ? " AND t.person_id=?" : ""}
     GROUP BY t.person_id, a.currency`, personId ? [personId] : []);
  const sum = new Map<string, number>();
  const add = (person: string, currency: string, v: number) => { const k = `${person}|${currency}`; sum.set(k, (sum.get(k) ?? 0) + v); };
  for (const r of rows) add(r.person_id, r.currency, -r.s);
  for (const d of listDebts(db, { settled: false })) {
    if (!d.person_id || (personId && d.person_id !== personId)) continue;
    const left = debtLeft(db, d);
    if (left) add(d.person_id, d.currency, d.direction === "owed_to_me" ? left : -left);
  }
  return [...sum].filter(([, v]) => v).map(([k, owed_minor]) => {
    const [person_id, currency] = k.split("|") as [string, string];
    return { person_id, currency, owed_minor };
  }).sort((a, b) => a.currency.localeCompare(b.currency));
}

export type RowLineKind = "share" | "repaid" | "lent" | "paidThem";
export type PersonLineKind = RowLineKind | "owesMe" | "iOwe" | "closed";

export function personLineKind(row: Pick<Transaction, "amount_minor" | "source">): RowLineKind {
  if (row.amount_minor < 0) return row.source === REPAY_SOURCE ? "paidThem" : "share";
  return row.source === PAID_BY_SOURCE ? "lent" : "repaid";
}

export const REPAY_SOURCE = "repay";
export const PAID_BY_SOURCE = "paid-by";

export const NOT_REPAYMENT = `NOT (t.person_id IS NOT NULL AND (t.amount_minor > 0 OR COALESCE(t.source, '')='${REPAY_SOURCE}'))`;

export interface PersonLine {
  id: string;
  date: string;
  row: Transaction | null;
  debt: Debt | null;
  currency: string;
  kind: PersonLineKind;
  amount_minor: number;
  purchase: Transaction | null;
  items: ShareItem[];
  balance_minor: number;
}

export function personHistory(db: SqlDriver, personId: string): PersonLine[] {
  const debts = listDebts(db).filter((d) => d.person_id === personId);
  const debtIds = debts.map((d) => d.id);
  const rows = db.all(
    `SELECT t.*, a.currency FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND (t.person_id=?${debtIds.length ? ` OR t.debt_id IN (${debtIds.map(() => "?").join(",")})` : ""}) ORDER BY t.date, t.rowid`,
    [personId, ...debtIds]) as unknown as (Transaction & { currency: string })[];
  type Raw = Omit<PersonLine, "balance_minor"> & { effect: number };
  const raw: Raw[] = rows.map(({ currency, ...row }) => {
    const purchase = row.share_of ? getRow(db, "transactions", row.share_of) ?? null : null;
    const viaDebt = !!row.debt_id && !row.person_id;
    const kind: PersonLineKind = viaDebt ? (row.amount_minor > 0 ? "repaid" : "paidThem") : personLineKind(row);
    return {
      id: row.id, date: row.date, row: row as Transaction, debt: null, currency, kind, amount_minor: Math.abs(row.amount_minor),
      purchase: purchase && !purchase.deleted ? purchase : null, items: shareItems(row.items), effect: -row.amount_minor,
    };
  });
  for (const d of debts) {
    const purchase = d.share_of ? getRow(db, "transactions", d.share_of) ?? null : null;
    const sign = d.direction === "owed_to_me" ? 1 : -1;
    raw.push({ id: d.id, date: `${d.opened_date}T00:00:00`, row: null, debt: d, currency: d.currency, kind: sign > 0 ? "owesMe" : "iOwe", amount_minor: d.amount_minor,
      purchase: purchase && !purchase.deleted ? purchase : null, items: shareItems(d.items), effect: sign * d.amount_minor });
    if (d.settled_date) {
      const left = Math.max(0, d.amount_minor - debtPaid(db, d));
      if (left) raw.push({ id: `${d.id}:closed`, date: `${d.settled_date}T23:59:59`, row: null, debt: d, currency: d.currency, kind: "closed", amount_minor: left, purchase: null, items: [], effect: -sign * left });
    }
  }
  raw.sort((a, b) => a.date.localeCompare(b.date));
  const running = new Map<string, number>();
  return raw.map(({ effect, ...l }) => {
    const balance = (running.get(l.currency) ?? 0) + effect;
    running.set(l.currency, balance);
    return { ...l, balance_minor: balance };
  });
}

export function personBetween(db: SqlDriver, personId: string): Debt[] {
  return listBetween(db).filter((d) => d.person_id === personId || d.other_id === personId);
}

export function personInUse(db: SqlDriver, personId: string): boolean {
  const named = db.get<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM transactions WHERE deleted=0 AND person_id=?) + (SELECT COUNT(*) FROM debts WHERE deleted=0 AND (person_id=? OR other_id=?)) AS n`,
    [personId, personId, personId]);
  return !!named?.n;
}

export function removePerson(db: SqlDriver, personId: string): boolean {
  if (personInUse(db, personId)) return false;
  remove(db, "people", personId);
  return true;
}

export function sharesOf(db: SqlDriver, purchaseId: string): Transaction[] {
  return listRows(db, "transactions", "deleted=0 AND share_of=? AND person_id IS NOT NULL", [purchaseId], "rowid");
}

export function toSplitQueue(db: SqlDriver): Transaction[] {
  return listRows(db, "transactions", "deleted=0 AND to_split=1 AND transfer_id IS NULL", [], "date DESC");
}

export function budgetPeople(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x))] : [];
  } catch { return []; }
}

function txLines(db: SqlDriver, personId: string, currency: string): (PersonLine & { row: Transaction })[] {
  return personHistory(db, personId).filter((l): l is PersonLine & { row: Transaction } => l.currency === currency && !!l.row?.person_id);
}

export function letItGo(db: SqlDriver, personId: string, currency: string, o: { categoryId?: string | null; day?: string } = {}): number {
  const owed = personBalances(db, personId).find((b) => b.currency === currency)?.owed_minor ?? 0;
  if (owed <= 0) return 0;
  const day = o.day ?? new Date().toISOString().slice(0, 10);
  return db.transaction(() => {
    let left = owed;
    for (const d of listDebts(db, { settled: false })) {
      if (left <= 0) break;
      if (d.person_id !== personId || d.currency !== currency || d.direction !== "owed_to_me") continue;
      const open = debtLeft(db, d);
      if (!open) continue;
      save(db, "debts", { ...d, settled_date: day });
      left -= open;
    }
    const covered = coveredRows(db, personId, currency);
    const shares = txLines(db, personId, currency).filter((l) => l.kind === "share").reverse();
    for (const { row, purchase } of shares) {
      if (left <= 0) break;
      const whole = -row.amount_minor;
      const open = whole - (covered.get(row.id) ?? 0);
      if (open <= 0) continue;
      const take = Math.min(open, left);
      const yours = {
        category_id: o.categoryId !== undefined ? o.categoryId : purchase?.category_id ?? null,
        tag_ids: purchase?.tag_ids ?? "[]",
      };
      left -= take;
      if (take === whole) {
        save(db, "transactions", { ...row, ...yours, person_id: null, items: null });
        continue;
      }
      save(db, "transactions", { ...row, amount_minor: -(whole - take), items: null, entered_amount_minor: null, entered_currency: null, exchange_rate: null });
      const { id: _id, updated_at: _u, deleted: _d, ...copy } = row;
      createTransaction(db, { ...copy, ...yours, amount_minor: -take, person_id: null, items: null, entered_amount_minor: null, entered_currency: null, exchange_rate: null });
    }
    return owed - left;
  });
}

export function coveredRows(db: SqlDriver, personId: string, currency: string): Map<string, number> {
  const lines = txLines(db, personId, currency);
  const out = new Map<string, number>();
  for (const sign of [-1, 1]) {
    const owed = lines.filter((l) => Math.sign(l.row.amount_minor) === sign);
    const room = (id: string, whole: number) => whole - (out.get(id) ?? 0);
    let left = 0;
    for (const pay of lines) {
      if (Math.sign(pay.row.amount_minor) !== -sign) continue;
      let amount = Math.abs(pay.row.amount_minor);
      for (const l of owed) {
        if (amount <= 0 || !pay.row.share_of || l.row.share_of !== pay.row.share_of) continue;
        const c = Math.min(room(l.row.id, Math.abs(l.row.amount_minor)), amount);
        if (c > 0) { out.set(l.row.id, (out.get(l.row.id) ?? 0) + c); amount -= c; }
      }
      left += amount;
    }
    for (const l of owed) {
      if (left <= 0) break;
      const c = Math.min(room(l.row.id, Math.abs(l.row.amount_minor)), left);
      if (c > 0) { out.set(l.row.id, (out.get(l.row.id) ?? 0) + c); left -= c; }
    }
  }
  return out;
}

export function markSharePaid(db: SqlDriver, shareId: string, day: string): string | null {
  const ctx = shareContext(db, shareId);
  if (!ctx) return null;
  const open = -ctx.row.amount_minor - (coveredRows(db, ctx.row.person_id!, ctx.currency).get(shareId) ?? 0);
  if (open <= 0) return null;
  const name = getRow(db, "people", ctx.row.person_id!)?.name ?? null;
  return createTransaction(db, { account_id: ctx.row.account_id, date: day, amount_minor: open, payee: name, person_id: ctx.row.person_id, source: REPAY_SOURCE, share_of: ctx.row.share_of }).id;
}

export function repayTarget(db: SqlDriver, personId: string, currency: string, direction: 1 | -1): string | null {
  const covered = coveredRows(db, personId, currency);
  const open = txLines(db, personId, currency).find((l) => Math.sign(l.row.amount_minor) === -direction
    && (covered.get(l.row.id) ?? 0) < Math.abs(l.row.amount_minor) && (l.kind === "share" || l.kind === "lent"));
  return open?.row.share_of ?? null;
}

export interface PurchaseLink { row: Transaction; kind: RowLineKind; currency: string; covered_minor: number }

export function purchaseLinks(db: SqlDriver, purchaseId: string): PurchaseLink[] {
  const rows = db.all(
    `SELECT t.*, a.currency FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.share_of=? AND t.person_id IS NOT NULL ORDER BY t.date, t.rowid`, [purchaseId]) as unknown as (Transaction & { currency: string })[];
  const cover = new Map<string, Map<string, number>>();
  return rows.map(({ currency, ...row }) => {
    const k = `${row.person_id}|${currency}`;
    if (!cover.has(k)) cover.set(k, coveredRows(db, row.person_id!, currency));
    return { row: row as Transaction, kind: personLineKind(row), currency, covered_minor: cover.get(k)!.get(row.id) ?? 0 };
  });
}

export function owingCounts(balances: PersonBalance[]): { owe_you: number; you_owe: number } {
  const them = new Set<string>(), me = new Set<string>();
  for (const b of balances) (b.owed_minor > 0 ? them : me).add(b.person_id);
  return { owe_you: them.size, you_owe: me.size };
}

export function repayOverflow(owedMinor: number, amountMinor: number): { record: number; extra: number } {
  const owed = Math.max(0, Math.trunc(owedMinor));
  const amount = Math.abs(Math.trunc(amountMinor));
  return { record: Math.min(owed, amount), extra: Math.max(0, amount - owed) };
}

function shareContext(db: SqlDriver, shareId: string): { row: Transaction; currency: string } | null {
  const row = getRow(db, "transactions", shareId);
  if (!row || row.deleted || !row.person_id || row.amount_minor >= 0 || row.source === REPAY_SOURCE) return null;
  const currency = db.get<{ currency: string }>("SELECT currency FROM accounts WHERE id=?", [row.account_id])?.currency;
  return currency ? { row, currency } : null;
}

export function shareRepayments(db: SqlDriver, shareId: string): number {
  const ctx = shareContext(db, shareId);
  if (!ctx) return 0;
  return coveredRows(db, ctx.row.person_id!, ctx.currency).get(shareId) ?? 0;
}

export interface RemovedShare { before: Transaction[]; created: string[] }

export function removeShare(db: SqlDriver, shareId: string, repayments: "income" | "delete" = "income"): RemovedShare | null {
  const ctx = shareContext(db, shareId);
  if (!ctx) return null;
  return db.transaction(() => {
    const out: RemovedShare = { before: [ctx.row], created: [] };
    let left = shareRepayments(db, shareId);
    remove(db, "transactions", shareId);
    const repaid = txLines(db, ctx.row.person_id!, ctx.currency).filter((l) => l.kind === "repaid").reverse()
      .sort((a, b) => Number(b.row.share_of === ctx.row.share_of) - Number(a.row.share_of === ctx.row.share_of));
    for (const { row } of repaid) {
      if (left <= 0) break;
      const take = Math.min(row.amount_minor, left);
      left -= take;
      out.before.push(row);
      const plain = { person_id: null, source: null, share_of: null, debt_id: null };
      if (take === row.amount_minor) {
        if (repayments === "delete") remove(db, "transactions", row.id);
        else save(db, "transactions", { ...row, ...plain });
        continue;
      }
      save(db, "transactions", { ...row, amount_minor: row.amount_minor - take });
      if (repayments === "income") {
        const { id: _id, updated_at: _u, deleted: _d, ...copy } = row;
        out.created.push(createTransaction(db, { ...copy, ...plain, amount_minor: take }).id);
      }
    }
    return out;
  });
}

export function undoRemoveShare(db: SqlDriver, r: RemovedShare): void {
  db.transaction(() => {
    for (const id of r.created) remove(db, "transactions", id);
    for (const row of r.before) save(db, "transactions", { ...row, deleted: 0 });
  });
}
