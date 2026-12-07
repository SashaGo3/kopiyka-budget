import { appendBlock, receiptPlace, type ReceiptLike } from "./receipt";
import { receiptSplit } from "./split";
import { toMinor } from "./money";

export interface ReceiptRead extends ReceiptLike {
  date?: string | null;
  category_id?: string | null;
}

export interface EntryNow {
  amount_minor: number | null;
  expense: boolean;
  currency: string;
  category_id: string | null;
  suggested: boolean;
  debt_id: string | null;
  payee: string | null;
  place: string | null;
  placeFromPhone: boolean;
  note: string;
  day: string;
}

export interface ReceiptFill {
  amount: number;
  unconverted: string | null;
  category_id?: string;
  payee?: string;
  place?: string;
  note?: string;
  day?: string;
}

export type ReceiptChange = "amount" | "date" | "shop" | "category" | "note";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const receiptDay = (r: ReceiptRead) => (r.date && DAY.test(r.date) ? r.date : null);
const crosses = (r: ReceiptRead, entry: EntryNow) => !!r.currency && r.currency !== entry.currency;

const takesCategory = (entry: EntryNow, r: ReceiptRead) => (!entry.category_id || entry.suggested) && !entry.debt_id && !!r.category_id;
const takesPlace = (entry: EntryNow, where: string | null) => !!where && (!entry.place || entry.placeFromPhone);

export function receiptChanges(entry: EntryNow, r: ReceiptRead, noteBlock: string): ReceiptChange[] {
  const out: ReceiptChange[] = [];
  if (crosses(r, entry) ? entry.amount_minor === null : entry.amount_minor === null || entry.amount_minor !== toMinor(r.total, entry.currency) || !entry.expense) out.push("amount");
  const day = receiptDay(r);
  if (day && day !== entry.day) out.push("date");
  const where = receiptPlace(r);
  if (takesPlace(entry, where) && entry.place !== where) out.push("shop");
  if (takesCategory(entry, r) && r.category_id !== entry.category_id) out.push("category");
  if (appendBlock(entry.note, noteBlock) !== entry.note) out.push("note");
  return out;
}

export function receiptFill(entry: EntryNow, r: ReceiptRead, rate: number | null, noteBlock: string): ReceiptFill {
  const cross = crosses(r, entry);
  const major = cross && rate ? r.total * rate : r.total;
  const fill: ReceiptFill = { amount: cross && !rate ? 0 : Math.round(major * 100) / 100, unconverted: cross && !rate ? r.currency! : null };
  if (takesCategory(entry, r)) fill.category_id = r.category_id!;
  if (r.merchant?.trim() && !entry.payee) fill.payee = r.merchant.trim();
  const where = receiptPlace(r);
  if (takesPlace(entry, where)) fill.place = where!;
  const note = appendBlock(entry.note, noteBlock);
  if (note !== entry.note) fill.note = note;
  const day = receiptDay(r);
  if (day && day !== entry.day) fill.day = day;
  return fill;
}

export interface SortedItem { price: number; category_id: string | null }

export interface ReceiptPlan {
  category_id: string | null;
  parts: { category_id: string; amount_minor: number }[];
  basis: number;
  rowOf: (string | null)[];
}

export const NOMINAL_BASIS = 1_000_000;

export function receiptPlan(items: SortedItem[], receiptTotal: number, entryTotalMinor: number, entryCategory: string | null): ReceiptPlan {
  const basis = entryTotalMinor > 0 ? entryTotalMinor : NOMINAL_BASIS;
  const plan = items.length ? receiptSplit(items, receiptTotal, basis, entryCategory) : { category_id: entryCategory, parts: [] };
  const own = new Set(plan.parts.map((x) => x.category_id));
  const rowOf = items.map((it) => (it.category_id && own.has(it.category_id) ? it.category_id : plan.category_id));
  return { ...plan, basis, rowOf };
}

export interface SavePart { amount_minor: number; category_id: string | null; person_id?: string | null }

export function receiptSave<P extends SavePart>(plan: { category_id: string | null; basis?: number }, parts: P[], wholeMinor: number, entryCategory: string | null): { category_id: string | null; parts: P[] } {
  const scale = plan.basis && wholeMinor > 0 ? wholeMinor / plan.basis : 1;
  const scaled = parts.map((x) => (x.person_id ? x : { ...x, amount_minor: Math.round(x.amount_minor * scale) })).filter((x) => x.amount_minor > 0);
  const own = (list: P[]) => list.filter((x) => !x.person_id);
  while (own(scaled).length && scaled.reduce((a, x) => a + x.amount_minor, 0) >= wholeMinor) {
    const smallest = own(scaled).reduce((a, b) => (b.amount_minor < a.amount_minor ? b : a));
    scaled.splice(scaled.indexOf(smallest), 1);
  }
  return { category_id: plan.category_id ?? entryCategory, parts: scaled };
}
