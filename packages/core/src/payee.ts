import type { SqlDriver, Row } from "./db";
import type { Transaction } from "./models";
import { archivedCategoryIds, getRow, jsonIds, listRows, save } from "./repo";
import { normalizeName } from "./logos";
import { chainOf } from "./shops";
import { carriedTagIds, uncarriedTagIds } from "./trips";

export type PayeeMatch = "exact" | "chain" | "similar";

export interface PayeeHistory {
  category_id: string | null;
  tag_ids: string[];
  place: string | null;
  lat: number | null;
  lon: number | null;
  match: PayeeMatch | null;
  by_amount: "sure" | "near" | null;
}

export function noPayeeHistory(): PayeeHistory {
  return { category_id: null, tag_ids: [], place: null, lat: null, lon: null, match: null, by_amount: null };
}

export function isFiledBefore(h: PayeeHistory): boolean {
  return h.category_id !== null;
}

export function isTrustedFiling(h: PayeeHistory): boolean {
  return h.category_id !== null && (h.match === "exact" || h.match === "chain");
}

const METHOD_WORDS = new Set([
  "blik", "przelew", "przelewy", "przelewy24", "p24", "payu", "tpay", "dotpay", "paypal",
  "platnosc", "platnosci", "zakup", "zakupy", "karta", "karty", "internet", "online", "ecommerce",
  "mobile", "apple", "google", "pay", "visa", "mastercard", "payment", "transfer", "oplata", "web",
  "переказ", "оплата", "платеж", "платіж",
]);

export function isMethodWord(word: string): boolean {
  const folded = word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0142/g, "l")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return METHOD_WORDS.has(folded);
}

function nameTries(payee: string | null | undefined, note?: string | null): { where: string; binds: string[]; match: PayeeMatch }[] {
  const shop = payee?.trim() || null;
  const title = note?.trim() || null;
  const byName = "(payee = ? COLLATE NOCASE OR notes = ? COLLATE NOCASE OR bank_note = ? COLLATE NOCASE)";
  const tries: { where: string; binds: string[]; match: PayeeMatch }[] = [];
  if (shop) tries.push({ where: byName, binds: [shop, shop, shop], match: "exact" });
  if (title && title.toLowerCase() !== shop?.toLowerCase()) tries.push({ where: byName, binds: [title, title, title], match: "exact" });
  const chain = chainOf(shop);
  if (chain && chain.length >= 4 && normalizeName(shop!) !== chain) {
    tries.push({ where: "payee LIKE ? COLLATE NOCASE", binds: [`%${chain}%`], match: "chain" });
  }
  const head = shop?.split(" ")[0];
  if (head && head.length >= 3 && head !== shop && !isMethodWord(head)) {
    tries.push({ where: "payee LIKE ? COLLATE NOCASE", binds: [`${head}%`], match: "similar" });
  }
  return tries;
}

const FILED = "(category_id IS NOT NULL OR tag_ids <> '[]')";

export interface PaymentAmount {
  amount_minor: number;
  account_id?: string | null;
}

export interface AmountRow {
  key: string;
  amount_minor: number;
  same_currency: boolean;
}

export interface AmountPick {
  key: string;
  sure: boolean;
}

export function pickByAmount(rows: AmountRow[], amount_minor: number): AmountPick | null {
  const target = Math.abs(amount_minor);
  if (!target) return null;
  const sign = Math.sign(amount_minor);
  const ways = new Map<string, number[]>();
  for (const r of rows) {
    if (!r.same_currency || Math.sign(r.amount_minor) !== sign) continue;
    const list = ways.get(r.key);
    if (list) list.push(Math.abs(r.amount_minor));
    else ways.set(r.key, [Math.abs(r.amount_minor)]);
  }
  if (ways.size < 2) return null;
  const exact = [...ways].filter(([, a]) => a.includes(target));
  if (exact.length > 1) return null;
  if (exact[0]) return { key: exact[0][0], sure: exact[0][1].filter((a) => a === target).length >= 2 };
  const near = [...ways].filter(([, a]) => target * 10 >= Math.min(...a) * 9 && target * 10 <= Math.max(...a) * 11);
  if (near.length !== 1 || !near[0]) return null;
  return { key: near[0][0], sure: false };
}

function wayKey(category_id: string | null, tag_ids: string[]): string {
  return `${category_id ?? ""}|${[...tag_ids].sort().join(",")}`;
}

function currencyOf(db: SqlDriver, account_id: string | null | undefined): string | null {
  if (!account_id) return null;
  return (db.get<Row>("SELECT currency FROM accounts WHERE id=?", [account_id])?.currency as string | undefined) ?? null;
}

function filedWays(db: SqlDriver, tries: ReturnType<typeof nameTries>, currency: string | null, exceptId?: string | null) {
  const except = exceptId ? " AND id <> ?" : "";
  const gone = archivedCategoryIds(listRows(db, "categories", "deleted=0"));
  const skip = uncarriedTagIds(db);
  for (const t of tries) {
    const rows = db.all<Row>(
      `SELECT category_id, tag_ids, amount_minor, (SELECT currency FROM accounts a WHERE a.id = transactions.account_id) AS currency FROM transactions WHERE deleted=0 AND transfer_id IS NULL AND person_id IS NULL AND ${FILED} AND ${t.where}${except} ORDER BY date DESC LIMIT 200`,
      exceptId ? [...t.binds, exceptId] : t.binds);
    if (!rows.length) continue;
    return rows.flatMap((r) => {
      const tag_ids = carriedTagIds(jsonIds((r.tag_ids as string | null) ?? null), skip);
      const category_id = (r.category_id as string | null) ?? null;
      if (!category_id && !tag_ids.length) return [];
      if (category_id && gone.has(category_id)) return [];
      return [{ category_id, tag_ids, key: wayKey(category_id, tag_ids), amount_minor: Number(r.amount_minor),
                same_currency: currency !== null && r.currency === currency }];
    });
  }
  return [];
}

export function payeeHistory(db: SqlDriver, payee: string | null | undefined, note?: string | null, payment?: PaymentAmount | null): PayeeHistory {
  const tries = nameTries(payee, note);
  if (!tries.length) return noPayeeHistory();

  const skip = uncarriedTagIds(db);
  const newest = (cols: string, has: string, keep: (row: Row) => boolean = () => true) => {
    for (const t of tries) {
      const rows = db.all<Row>(
        `SELECT ${cols} FROM transactions WHERE deleted=0 AND transfer_id IS NULL AND person_id IS NULL AND ${has} AND ${t.where} ORDER BY date DESC LIMIT 20`, t.binds);
      const row = rows.find(keep);
      if (row) return { row, match: t.match };
    }
    return undefined;
  };
  const ownTags = (row: Row) => carriedTagIds(jsonIds((row.tag_ids as string | null) ?? null), skip);
  const filed = newest("category_id, tag_ids", FILED, (row) => row.category_id != null || ownTags(row).length > 0);
  const gone = archivedCategoryIds(listRows(db, "categories", "deleted=0"));
  const filedCategory = (filed?.row.category_id as string | null) ?? null;
  const archived = !!filedCategory && gone.has(filedCategory);
  const seen = newest("place, lat, lon", "((place IS NOT NULL AND place <> '') OR lat IS NOT NULL)");
  const pick = filed && payment ? amountPick(db, tries, payment) : null;
  if (pick) {
    return {
      category_id: pick.way.category_id,
      tag_ids: pick.way.tag_ids,
      place: (seen?.row.place as string | null) || null,
      lat: (seen?.row.lat as number | null) ?? null,
      lon: (seen?.row.lon as number | null) ?? null,
      match: filed!.match,
      by_amount: pick.sure ? "sure" : "near",
    };
  }
  return {
    by_amount: null,
    category_id: archived ? null : filedCategory,
    tag_ids: filed ? ownTags(filed.row) : [],
    place: (seen?.row.place as string | null) || null,
    lat: (seen?.row.lat as number | null) ?? null,
    lon: (seen?.row.lon as number | null) ?? null,
    match: archived ? null : filed?.match ?? null,
  };
}

function amountPick(db: SqlDriver, tries: ReturnType<typeof nameTries>, payment: PaymentAmount) {
  const ways = filedWays(db, tries, currencyOf(db, payment.account_id));
  const pick = pickByAmount(ways, payment.amount_minor);
  const way = pick && ways.find((w) => w.key === pick.key);
  return pick && way ? { way, sure: pick.sure } : null;
}

export interface PayeeOption {
  category_id: string | null;
  tag_ids: string[];
  count: number;
}

export function payeeOptions(db: SqlDriver, payee: string | null | undefined, note?: string | null, limit = 6, exceptId?: string | null, payment?: PaymentAmount | null): PayeeOption[] {
  const ways = filedWays(db, nameTries(payee, note), currencyOf(db, payment?.account_id), exceptId);
  const out = new Map<string, PayeeOption>();
  for (const w of ways) {
    const seen = out.get(w.key);
    if (seen) seen.count++;
    else out.set(w.key, { category_id: w.category_id, tag_ids: w.tag_ids, count: 1 });
  }
  const picked = payment ? pickByAmount(ways, payment.amount_minor)?.key : undefined;
  const first = (o: PayeeOption) => (picked !== undefined && wayKey(o.category_id, o.tag_ids) === picked ? 1 : 0);
  return [...out.values()].sort((a, b) => first(b) - first(a) || b.count - a.count).slice(0, limit);
}

export function samePaymentSince(db: SqlDriver, o: { account_id: string; amount_minor: number; sinceIso: string }): Transaction | null {
  return db.get<Row>(
    `SELECT * FROM transactions WHERE deleted=0 AND account_id=? AND amount_minor=? AND date>=? ORDER BY date DESC LIMIT 1`,
    [o.account_id, o.amount_minor, o.sinceIso]) as Transaction | undefined ?? null;
}

export interface FillIn {
  payee?: string | null;
  place?: string | null;
  category_id?: string | null;
  tag_ids?: string[] | null;
  lat?: number | null;
  lon?: number | null;
}

export function fillPending(db: SqlDriver, id: string, patch: FillIn, confirm = false): Transaction | null {
  const row = getRow(db, "transactions", id);
  if (!row || row.deleted || !row.pending) return null;
  const category_id = row.category_id || patch.category_id || null;
  const point = row.lat === null && row.lon === null && patch.lat != null && patch.lon != null;
  return save(db, "transactions", {
    ...row,
    payee: row.payee || patch.payee || null,
    place: row.place || patch.place || null,
    category_id,
    lat: point ? patch.lat! : row.lat,
    lon: point ? patch.lon! : row.lon,
    tag_ids: row.tag_ids !== "[]" ? row.tag_ids : JSON.stringify(patch.tag_ids ?? []),
    pending: confirm && category_id ? 0 : row.pending,
  });
}
