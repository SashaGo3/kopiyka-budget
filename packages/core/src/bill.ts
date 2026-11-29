/**
 * A bill shared at a table: who had what, and what each person's part comes to (DATA.md rule 23).
 *
 * The receipt's lines are sorted into holders: yours, a friend's, or everyone's. Everyone's — and
 * whatever the receipt does not account for (a service charge it printed as a total, a tip) — is the
 * pool, divided equally between you and every friend whose amount was not typed by hand. A typed
 * amount is the whole of that friend's part.
 *
 * Nothing here is stored except as a draft (`split_draft`, put off with "Later"): the split itself
 * is written as ordinary rows by the entry sheet, the friends' shares carrying their `person_id`.
 */
import type { ShareItem } from "./models";
import { divideShares } from "./people";

/** "me", "all" (shared equally) or a friend's person id. */
export type Holder = string;
export const ME = "me";
export const ALL = "all";

/** A receipt line, in minor units of the entry's currency, and whose it is. */
export interface BillItem { key: string; name: string; amount_minor: number; holder: Holder }

/** A friend at the table: what was typed for them (null: their items plus an equal share). */
export interface BillFriend { person_id: string; fixed: number | null; items: ShareItem[] }

export interface BillShares {
  /** Your part: your items and your equal share. What the entry itself is for. */
  me: number;
  /** Each friend's part, in the order given. */
  friends: number[];
  /** What was divided equally, and between how many. */
  pool: number;
  ways: number;
}

const sum = (xs: { amount_minor: number }[]) => xs.reduce((a, x) => a + x.amount_minor, 0);

/** The items a holder has: the receipt's lines given to them, plus (for a friend) any typed by hand. */
export function itemsOf(bill: BillItem[], holder: Holder, extra: ShareItem[] = []): ShareItem[] {
  return [...bill.filter((b) => b.holder === holder).map((b) => ({ name: b.name, amount_minor: b.amount_minor })), ...extra];
}

/**
 * Everyone's part of `total`. `ownParts` is what is already carved off as parts of your own spending.
 * The pool is divided you first, so the odd cent is yours (`divideShares`). `null` when the claims
 * come to more than the total.
 */
export function shareBill(total: number, bill: BillItem[], friends: BillFriend[], ownParts = 0): BillShares | null {
  const mine = sum(itemsOf(bill, ME));
  const theirs = friends.map((f) => f.fixed ?? sum(itemsOf(bill, f.person_id, f.items)));
  const pool = total - ownParts - mine - theirs.reduce((a, b) => a + b, 0);
  if (pool < 0) return null;
  const equal = friends.filter((f) => f.fixed === null).length;
  const shares = divideShares(pool, [1, ...Array.from({ length: equal }, () => 1)]);
  let n = 1;
  return {
    me: mine + (shares[0] ?? 0),
    friends: friends.map((f, i) => (f.fixed !== null ? f.fixed : theirs[i]! + shares[n++]!)),
    pool, ways: equal + 1,
  };
}

/**
 * A receipt's lines as amounts of the entry: each line's share of `total`, measured against the
 * receipt's total or the lines' sum, whichever is larger — the same rule as `receiptSplit`, so a
 * receipt in another currency, or one with a discount the reader skipped, still adds up.
 */
export function billFromReceipt(items: { name: string; price: number }[], receiptTotal: number, total: number): Omit<BillItem, "key" | "holder">[] {
  const all = items.reduce((a, it) => a + (it.price > 0 ? it.price : 0), 0);
  const basis = Math.max(receiptTotal > 0 ? receiptTotal : 0, all);
  if (!basis || !total) return [];
  return items.filter((it) => it.price > 0 && it.name.trim())
    .map((it) => ({ name: it.name.trim(), amount_minor: Math.round((it.price / basis) * Math.abs(total)) }))
    .filter((it) => it.amount_minor > 0);
}

/** What "Later" keeps of a split with friends, so opening it again picks up where it was left. */
export interface SplitDraft {
  friends: BillFriend[];
  bill: BillItem[];
  /** Who paid: null for you, else the friend's person id. */
  payer: string | null;
}

/** The draft as stored, read safely: anything malformed reads as none. */
export function splitDraft(json: string | null | undefined): SplitDraft | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<SplitDraft>;
    if (!v || !Array.isArray(v.friends) || !Array.isArray(v.bill)) return null;
    const friends = v.friends.filter((f): f is BillFriend => !!f && typeof f.person_id === "string")
      .map((f) => ({ person_id: f.person_id, fixed: Number.isInteger(f.fixed) ? f.fixed : null, items: Array.isArray(f.items) ? f.items.filter((x) => x && typeof x.name === "string" && Number.isInteger(x.amount_minor)) : [] }));
    const bill = v.bill.filter((b): b is BillItem => !!b && typeof b.name === "string" && Number.isInteger(b.amount_minor) && typeof b.holder === "string")
      .map((b, i) => ({ key: typeof b.key === "string" ? b.key : `b${i}`, name: b.name, amount_minor: b.amount_minor, holder: b.holder }));
    const payer = typeof v.payer === "string" && friends.some((f) => f.person_id === v.payer) ? v.payer : null;
    return friends.length || bill.length ? { friends, bill, payer } : null;
  } catch { return null; }
}

/** `SplitDraft` as the column stores it: NULL when there is nothing worth keeping. */
export function draftToStore(d: SplitDraft | null | undefined): string | null {
  if (!d || (!d.friends.length && !d.bill.length)) return null;
  return JSON.stringify(d);
}

/** The text handed to the share sheet: each person, what they owe and what for, one block each. */
export function billText(o: {
  title: string; total: string; lines: { name: string; amount: string; items: string[] }[]; paidBy?: string | null;
}): string {
  const head = [o.title, o.total, o.paidBy].filter(Boolean).join(" · ");
  const blocks = o.lines.map((l) => [`${l.name}: ${l.amount}`, ...l.items.map((it) => `  · ${it}`)].join("\n"));
  return [head, ...blocks].join("\n\n");
}
