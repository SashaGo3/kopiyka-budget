import type { ShareItem } from "./models";
import { divideShares } from "./people";

export type Holder = string;
export const ME = "me";
export const ALL = "all";

export interface BillItem { key: string; name: string; amount_minor: number; holder: Holder }

export interface BillFriend { person_id: string; fixed: number | null; items: ShareItem[] }

export interface BillShares {
  me: number;
  friends: number[];
  pool: number;
  ways: number;
}

const sum = (xs: { amount_minor: number }[]) => xs.reduce((a, x) => a + x.amount_minor, 0);

export function itemsOf(bill: BillItem[], holder: Holder, extra: ShareItem[] = []): ShareItem[] {
  return [...bill.filter((b) => b.holder === holder).map((b) => ({ name: b.name, amount_minor: b.amount_minor })), ...extra];
}

export function shareBill(total: number, bill: BillItem[], friends: BillFriend[], ownParts = 0, mineFixed: number | null = null): BillShares | null {
  const mine = mineFixed ?? sum(itemsOf(bill, ME));
  const theirs = friends.map((f) => f.fixed ?? sum(itemsOf(bill, f.person_id, f.items)));
  const pool = total - ownParts - mine - theirs.reduce((a, b) => a + b, 0);
  if (pool < 0) return null;
  const equal = friends.filter((f) => f.fixed === null).length;
  if (mineFixed !== null) {
    if (!equal) return pool === 0 ? { me: mine, friends: theirs, pool: 0, ways: 0 } : null;
    const split = divideShares(pool, Array.from({ length: equal }, () => 1));
    let k = 0;
    return { me: mine, friends: friends.map((f, i) => (f.fixed !== null ? f.fixed : theirs[i]! + split[k++]!)), pool, ways: equal };
  }
  const shares = divideShares(pool, [1, ...Array.from({ length: equal }, () => 1)]);
  let n = 1;
  return {
    me: mine + (shares[0] ?? 0),
    friends: friends.map((f, i) => (f.fixed !== null ? f.fixed : theirs[i]! + shares[n++]!)),
    pool, ways: equal + 1,
  };
}

export function billFromReceipt(items: { name: string; price: number }[], receiptTotal: number, total: number): Omit<BillItem, "key" | "holder">[] {
  const all = items.reduce((a, it) => a + (it.price > 0 ? it.price : 0), 0);
  const basis = Math.max(receiptTotal > 0 ? receiptTotal : 0, all);
  if (!basis || !total) return [];
  const kept = items.filter((it) => it.price > 0 && it.name.trim());
  const exact = kept.map((it) => (it.price / basis) * Math.abs(total));
  const out = exact.map(Math.floor);
  let left = Math.round(exact.reduce((a, b) => a + b, 0)) - out.reduce((a, b) => a + b, 0);
  for (const i of exact.map((v, k) => k).sort((a, b) => (exact[b]! - out[b]!) - (exact[a]! - out[a]!) || a - b)) {
    if (left <= 0) break;
    out[i]!++;
    left--;
  }
  return kept.map((it, i) => ({ name: it.name.trim(), amount_minor: out[i]! })).filter((it) => it.amount_minor > 0);
}

export interface SplitDraft {
  friends: BillFriend[];
  bill: BillItem[];
  payer: string | null;
  mine?: number | null;
}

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
    const mine = Number.isInteger(v.mine) && (v.mine as number) >= 0 ? v.mine as number : null;
    return friends.length || bill.length ? { friends, bill, payer, ...(mine !== null ? { mine } : {}) } : null;
  } catch { return null; }
}

export function draftToStore(d: SplitDraft | null | undefined): string | null {
  if (!d || (!d.friends.length && !d.bill.length)) return null;
  return JSON.stringify(d);
}

export function billText(o: {
  title: string; total: string; lines: { name: string; amount: string; items: string[] }[]; paidBy?: string | null;
}): string {
  const head = [o.title, o.total, o.paidBy].filter(Boolean).join(" · ");
  const blocks = o.lines.map((l) => [`${l.name}: ${l.amount}`, ...l.items.map((it) => `  · ${it}`)].join("\n"));
  return [head, ...blocks].join("\n\n");
}

export function partsFromLines<P extends { key: string; amount_minor: number }>(parts: P[], bill: BillItem[]): (P & { items?: ShareItem[] })[] {
  return parts.map((p) => {
    const items = itemsOf(bill, p.key);
    return items.length ? { ...p, amount_minor: sum(items), items } : p;
  });
}
