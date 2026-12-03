import type { SqlDriver } from "./db";
import type { Person, ShareItem, Transaction } from "./models";
import { createTransaction, getRow, listRows, save } from "./repo";
import { newId } from "./ids";

export const NO_PERSON = "t.person_id IS NULL";

export function listPeople(db: SqlDriver, o: { archived?: boolean } = {}): Person[] {
  return listRows(db, "people", o.archived ? "deleted=0" : "deleted=0 AND archived=0", [], "sort, name COLLATE NOCASE");
}

export function peopleGroups(people: Person[]): Map<string, Person[]> {
  const all = new Map<string, Person[]>();
  for (const p of people) if (p.group_id) all.set(p.group_id, [...(all.get(p.group_id) ?? []), p]);
  for (const [id, members] of all) if (members.length < 2) all.delete(id);
  return all;
}

export function groupName(names: string[], and: string): string {
  const first = names.map((n) => n.trim().split(/\s+/)[0] || n.trim()).filter(Boolean);
  if (first.length < 2) return first[0] ?? "";
  return `${first.slice(0, -1).join(", ")} ${and} ${first[first.length - 1]}`;
}

export function groupPeople(db: SqlDriver, ids: string[], groupId?: string): string | null {
  const members = [...new Set(ids)].map((id) => getRow(db, "people", id)).filter((p): p is Person => !!p && !p.deleted);
  if (members.length < 2) { if (groupId) ungroup(db, groupId); return null; }
  const id = groupId ?? newId();
  const keep = new Set(members.map((p) => p.id));
  const left = new Set<string>();
  db.transaction(() => {
    for (const p of listRows(db, "people", "deleted=0 AND group_id=?", [id])) if (!keep.has(p.id)) save(db, "people", { ...p, group_id: null });
    for (const p of members) {
      if (p.group_id === id) continue;
      if (p.group_id) left.add(p.group_id);
      save(db, "people", { ...p, group_id: id });
    }
    for (const g of left) clearLoneGroup(db, g);
  });
  return id;
}

export function leaveGroup(db: SqlDriver, personId: string): void {
  const p = getRow(db, "people", personId);
  if (!p?.group_id) return;
  const g = p.group_id;
  db.transaction(() => {
    save(db, "people", { ...p, group_id: null });
    clearLoneGroup(db, g);
  });
}

export function ungroup(db: SqlDriver, groupId: string): void {
  db.transaction(() => {
    for (const p of listRows(db, "people", "deleted=0 AND group_id=?", [groupId])) save(db, "people", { ...p, group_id: null });
  });
}

function clearLoneGroup(db: SqlDriver, groupId: string): void {
  const rest = listRows(db, "people", "deleted=0 AND group_id=?", [groupId]);
  if (rest.length === 1) save(db, "people", { ...rest[0]!, group_id: null });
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
  return rows.filter((r) => r.s).map((r) => ({ person_id: r.person_id, currency: r.currency, owed_minor: -r.s }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export type PersonLineKind = "share" | "repaid" | "lent" | "paidThem";

export function personLineKind(row: Pick<Transaction, "amount_minor" | "source">): PersonLineKind {
  if (row.amount_minor < 0) return row.source === REPAY_SOURCE ? "paidThem" : "share";
  return row.source === PAID_BY_SOURCE ? "lent" : "repaid";
}

export const REPAY_SOURCE = "repay";
export const PAID_BY_SOURCE = "paid-by";

export const NOT_REPAYMENT = `NOT (t.person_id IS NOT NULL AND (t.amount_minor > 0 OR COALESCE(t.source, '')='${REPAY_SOURCE}'))`;

export interface PersonLine {
  row: Transaction;
  currency: string;
  kind: PersonLineKind;
  purchase: Transaction | null;
  items: ShareItem[];
  balance_minor: number;
}

export function personHistory(db: SqlDriver, personId: string): PersonLine[] {
  const rows = db.all(
    `SELECT t.*, a.currency FROM transactions t JOIN accounts a ON a.id=t.account_id
     WHERE t.deleted=0 AND t.person_id=? ORDER BY t.date, t.rowid`, [personId]) as unknown as (Transaction & { currency: string })[];
  const running = new Map<string, number>();
  return rows.map(({ currency, ...row }) => {
    const balance = (running.get(currency) ?? 0) - row.amount_minor;
    running.set(currency, balance);
    const purchase = row.share_of ? getRow(db, "transactions", row.share_of) ?? null : null;
    return {
      row: row as Transaction, currency, kind: personLineKind(row),
      purchase: purchase && !purchase.deleted ? purchase : null, items: shareItems(row.items), balance_minor: balance,
    };
  });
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

export function letItGo(db: SqlDriver, personId: string, currency: string, o: { categoryId?: string | null } = {}): number {
  const owed = personBalances(db, personId).find((b) => b.currency === currency)?.owed_minor ?? 0;
  if (owed <= 0) return 0;
  return db.transaction(() => {
    const shares = personHistory(db, personId).filter((l) => l.currency === currency && l.kind === "share").reverse();
    let left = owed;
    for (const { row, purchase } of shares) {
      if (left <= 0) break;
      const share = -row.amount_minor;
      const yours = {
        category_id: o.categoryId !== undefined ? o.categoryId : purchase?.category_id ?? null,
        tag_ids: purchase?.tag_ids ?? "[]",
      };
      if (share <= left) {
        save(db, "transactions", { ...row, ...yours, person_id: null, items: null });
        left -= share;
        continue;
      }
      save(db, "transactions", { ...row, amount_minor: -(share - left), items: null, entered_amount_minor: null, entered_currency: null, exchange_rate: null });
      const { id: _id, updated_at: _u, deleted: _d, ...copy } = row;
      createTransaction(db, { ...copy, ...yours, amount_minor: -left, person_id: null, items: null, entered_amount_minor: null, entered_currency: null, exchange_rate: null });
      left = 0;
    }
    return owed - left;
  });
}

export function coveredRows(db: SqlDriver, personId: string, currency: string): Map<string, number> {
  const lines = personHistory(db, personId).filter((l) => l.currency === currency);
  const out = new Map<string, number>();
  for (const sign of [-1, 1]) {
    let left = lines.filter((l) => Math.sign(l.row.amount_minor) === -sign).reduce((a, l) => a + Math.abs(l.row.amount_minor), 0);
    for (const l of lines) {
      if (Math.sign(l.row.amount_minor) !== sign || left <= 0) continue;
      const c = Math.min(Math.abs(l.row.amount_minor), left);
      out.set(l.row.id, c);
      left -= c;
    }
  }
  return out;
}

export function repayTarget(db: SqlDriver, personId: string, currency: string, direction: 1 | -1): string | null {
  const covered = coveredRows(db, personId, currency);
  const open = personHistory(db, personId).find((l) => l.currency === currency && Math.sign(l.row.amount_minor) === -direction
    && (covered.get(l.row.id) ?? 0) < Math.abs(l.row.amount_minor) && (l.kind === "share" || l.kind === "lent"));
  return open?.row.share_of ?? null;
}

export interface PurchaseLink { row: Transaction; kind: PersonLineKind; currency: string; covered_minor: number }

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
