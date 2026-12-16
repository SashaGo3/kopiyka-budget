import type { SqlDriver } from "./db";
import { newId } from "./ids";
import type { Account, Transaction } from "./models";
import { getRow, jsonIds, listRows, remove, save } from "./repo";
import { cachedRate, latestCachedRate } from "./rates";

export const PAIR_WINDOW_MINUTES = 180;
export const SWEEP_DAYS = 14;
export const SYNTH_SOURCE = "shortcut-transfer";

export interface BankRef { own?: string; other?: string; balance?: number; fx?: BankFx; apart?: true }
export interface BankFx { minor: number; currency: string }

function readFx(v: unknown): BankFx | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const minor = typeof o.minor === "number" && Number.isFinite(o.minor) ? Math.abs(Math.round(o.minor)) : 0;
  const currency = typeof o.currency === "string" && /^[A-Z]{3}$/.test(o.currency) ? o.currency : null;
  return minor > 0 && currency ? { minor, currency } : null;
}

export function last4(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : null;
}

export function readBankRef(raw: string | null | undefined): BankRef | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const own = typeof v.own === "string" ? last4(v.own) : null;
    const other = typeof v.other === "string" ? last4(v.other) : null;
    const balance = typeof v.balance === "number" && Number.isFinite(v.balance) ? v.balance : null;
    const fx = readFx(v.fx);
    return own || other || fx ? { ...(own ? { own } : {}), ...(other ? { other } : {}), ...(balance !== null ? { balance } : {}), ...(fx ? { fx } : {}), ...(v.apart === true ? { apart: true as const } : {}) } : null;
  } catch { return null; }
}

export function writeBankRef(ref: { own?: string | null; other?: string | null; balance?: number | null; fx?: { minor?: number | null; currency?: string | null } | null; apart?: boolean }): string | null {
  const own = last4(ref.own), other = last4(ref.other);
  const fx = readFx(ref.fx);
  if (!own && !other && !fx) return null;
  const balance = typeof ref.balance === "number" && Number.isFinite(ref.balance) ? ref.balance : null;
  return JSON.stringify({ ...(own ? { own } : {}), ...(other ? { other } : {}), ...(balance !== null ? { balance } : {}), ...(fx ? { fx } : {}), ...(ref.apart ? { apart: true } : {}) });
}

function numbersSeen(db: SqlDriver, a: Account): Set<string> {
  const seen = new Set(accountNumbers(a));
  for (const r of db.all<{ bank_ref: string }>("SELECT bank_ref FROM transactions WHERE deleted=0 AND account_id=? AND bank_ref IS NOT NULL AND COALESCE(source, '')<>?", [a.id, SYNTH_SOURCE])) {
    const own = readBankRef(r.bank_ref)?.own;
    if (own) seen.add(own);
  }
  return seen;
}

function exchangeAccount(db: SqlDriver, fx: BankFx | undefined, other: string | undefined, notId: string): Account | null {
  if (!fx) return null;
  const hits = listRows(db, "accounts", "deleted=0 AND archived=0 AND currency=? AND id<>?", [fx.currency, notId]);
  if (hits.length === 1) return hits[0]!;
  const seen = hits.map((a) => ({ a, numbers: numbersSeen(db, a) }));
  if (other && seen.some((x) => x.numbers.has(other))) return null;
  const unseen = seen.filter((x) => x.numbers.size === 0);
  return unseen.length === 1 ? unseen[0]!.a : null;
}

function inferredHolder(db: SqlDriver, digits: string | undefined, row: Transaction): Account | null {
  if (!digits) return null;
  const holders = new Set(listRows(db, "transactions", "deleted=0 AND source=? AND transfer_id IS NOT NULL AND bank_ref IS NOT NULL AND account_id<>?", [SYNTH_SOURCE, row.account_id])
    .filter((c) => readBankRef(c.bank_ref)?.own === digits && minutesApart(c.date, row.date) <= PAIR_WINDOW_MINUTES)
    .map((c) => c.account_id));
  return holders.size === 1 ? getRow(db, "accounts", [...holders][0]!) ?? null : null;
}

export function accountNumbers(a: Pick<Account, "numbers"> | { numbers?: string | null }): string[] {
  return jsonIds(a.numbers ?? "[]").map(last4).filter((x): x is string => !!x);
}

export function accountForNumber(db: SqlDriver, digits: string | null | undefined): Account | null {
  const d = last4(digits);
  if (!d) return null;
  const hits = listRows(db, "accounts", "deleted=0 AND archived=0 AND numbers LIKE ?", [`%"${d}"%`]).filter((a) => accountNumbers(a).includes(d));
  return hits.length === 1 ? hits[0]! : null;
}

function accountNumbersKnown(db: SqlDriver, digits: string | null | undefined): boolean {
  const d = last4(digits);
  if (!d) return false;
  return listRows(db, "accounts", "deleted=0 AND numbers LIKE ?", [`%"${d}"%`]).some((a) => accountNumbers(a).includes(d));
}

export function refsPair(a: BankRef, b: BankRef): boolean {
  const ab = a.other && b.own ? a.other === b.own : null;
  const ba = a.own && b.other ? a.own === b.other : null;
  if (ab === false || ba === false) return false;
  if (a.own && b.own && a.own === b.own) return false;
  return ab === true || ba === true;
}

const ms = (iso: string) => Date.parse(iso);
const minutesApart = (a: string, b: string) => Math.abs(ms(a) - ms(b)) / 60_000;

function currencyOf(db: SqlDriver, accountId: string): string | null {
  return db.get<{ currency: string }>(`SELECT currency FROM accounts WHERE id=?`, [accountId])?.currency ?? null;
}

function join(db: SqlDriver, out: Transaction, inn: Transaction, transfer_id = newId()): string {
  const fromCur = currencyOf(db, out.account_id) ?? "";
  const toCur = currencyOf(db, inn.account_id) ?? "";
  const from = Math.abs(out.amount_minor), to = Math.abs(inn.amount_minor);
  const cross = fromCur !== toCur;
  const rate = cross && from > 0 && to > 0 ? to / from : null;
  const shared = { transfer_id, category_id: null, tag_ids: "[]", pending: 1 as const, refunded_minor: 0 };
  save(db, "transactions", { ...out, ...shared, amount_minor: -from,
    entered_amount_minor: cross && to > 0 ? to : null, entered_currency: cross && to > 0 ? toCur : null, exchange_rate: rate });
  save(db, "transactions", { ...inn, ...shared, amount_minor: to,
    entered_amount_minor: cross && from > 0 ? from : null, entered_currency: cross && from > 0 ? fromCur : null, exchange_rate: rate ? 1 / rate : null });
  return transfer_id;
}

function partnerOf(db: SqlDriver, leg: Transaction): Transaction | null {
  if (!leg.transfer_id) return null;
  return listRows(db, "transactions", "deleted=0 AND transfer_id=? AND id<>?", [leg.transfer_id, leg.id])[0] ?? null;
}

export type PairOutcome =
  | { kind: "paired"; transfer_id: string }
  | { kind: "replaced"; transfer_id: string }
  | { kind: "inferred"; transfer_id: string }
  | { kind: "duplicate" }
  | null;

function rehome(db: SqlDriver, row: Transaction, ref: BankRef): Transaction {
  if (row.source === SYNTH_SOURCE || !row.source?.startsWith("shortcut")) return row;
  const home = accountForNumber(db, ref.own);
  if (!home || home.id === row.account_id) return row;
  const sign = row.amount_minor < 0 ? -1 : 1;
  const amount = home.currency === currencyOf(db, row.account_id) ? row.amount_minor
    : row.entered_currency === home.currency && row.entered_amount_minor ? sign * Math.abs(row.entered_amount_minor)
    : null;
  if (amount === null) return row;
  const moved: Transaction = { ...row, account_id: home.id, amount_minor: amount, entered_amount_minor: null, entered_currency: null, exchange_rate: null };
  save(db, "transactions", moved);
  return getRow(db, "transactions", row.id) ?? moved;
}

export function pairTransferLeg(db: SqlDriver, id: string): PairOutcome {
  const found = getRow(db, "transactions", id);
  if (!found || found.deleted || found.transfer_id || found.recurring_id || found.pending !== 1 || found.amount_minor === 0) return null;
  const ref = readBankRef(found.bank_ref);
  if (!ref || ref.apart) return null;
  const row = rehome(db, found, ref);
  const outgoing = row.amount_minor < 0;
  const rowCur = currencyOf(db, row.account_id);

  const near = listRows(db, "transactions", `deleted=0 AND bank_ref IS NOT NULL AND id<>? AND account_id<>? AND ${outgoing ? "amount_minor>0" : "amount_minor<0"}`, [row.id, row.account_id])
    .filter((c) => {
      const r = readBankRef(c.bank_ref);
      return !!r && !r.apart && !c.recurring_id && refsPair(ref, r) && minutesApart(c.date, row.date) <= PAIR_WINDOW_MINUTES;
    });

  const dup = ref.balance === undefined ? undefined : listRows(db, "transactions", "deleted=0 AND id<>? AND account_id=? AND amount_minor=? AND transfer_id IS NOT NULL AND bank_ref IS NOT NULL", [row.id, row.account_id, row.amount_minor])
    .find((c) => {
      const r = readBankRef(c.bank_ref);
      return !!r && r.balance === ref.balance && r.own === ref.own && r.other === ref.other && minutesApart(c.date, row.date) <= PAIR_WINDOW_MINUTES;
    });
  if (dup) { remove(db, "transactions", row.id); return { kind: "duplicate" }; }

  const free = near.map((c) => ({ c, partner: partnerOf(db, c) }))
    .filter(({ c, partner }) => !c.transfer_id || (partner?.source === SYNTH_SOURCE && partner.account_id === row.account_id));
  const score = (c: Transaction) => {
    const sameAmount = rowCur !== null && currencyOf(db, c.account_id) === rowCur && Math.abs(c.amount_minor) === Math.abs(row.amount_minor);
    return [sameAmount ? 0 : 1, minutesApart(c.date, row.date)] as const;
  };
  free.sort((a, b) => { const x = score(a.c), y = score(b.c); return x[0] - y[0] || x[1] - y[1]; });
  const best = free[0];
  if (best) {
    const { c, partner } = best;
    if (partner) {
      remove(db, "transactions", partner.id);
      const tid = join(db, outgoing ? row : c, outgoing ? c : row, c.transfer_id!);
      return { kind: "replaced", transfer_id: tid };
    }
    return { kind: "paired", transfer_id: join(db, outgoing ? row : c, outgoing ? c : row) };
  }

  if (near.length) return null;
  const other = accountForNumber(db, ref.other) ?? (accountNumbersKnown(db, ref.other) ? null : exchangeAccount(db, ref.fx, ref.other, row.account_id) ?? inferredHolder(db, ref.other, row));
  if (!other || other.id === row.account_id) return null;
  const day = row.date.slice(0, 10);
  const rate = rowCur === other.currency ? 1 : (rowCur ? cachedRate(db, rowCur, other.currency, day) ?? latestCachedRate(db, rowCur, other.currency)?.rate ?? null : null);
  const amount = ref.fx && ref.fx.currency === other.currency ? ref.fx.minor : rate ? Math.round(Math.abs(row.amount_minor) * rate) : 0;
  const synth: Transaction = {
    ...row, id: newId(), account_id: other.id, amount_minor: outgoing ? amount : -amount, source: SYNTH_SOURCE,
    bank_ref: writeBankRef({ own: ref.other, other: ref.own }), photo: null, lat: null, lon: null, place: null,
    entered_amount_minor: null, entered_currency: null, exchange_rate: null,
  };
  save(db, "transactions", synth);
  const tid = join(db, outgoing ? row : synth, outgoing ? synth : row);
  return { kind: "inferred", transfer_id: tid };
}

export function pairTransferLegs(db: SqlDriver, now = new Date()): number {
  const since = new Date(now.getTime() - SWEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const waiting = db.all<{ id: string }>(
    `SELECT id FROM transactions WHERE deleted=0 AND pending=1 AND transfer_id IS NULL AND bank_ref IS NOT NULL AND date>=? ORDER BY date, rowid`, [since]);
  let n = 0;
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    for (const { id } of waiting) {
      const now = getRow(db, "transactions", id);
      if (!now || now.deleted || now.transfer_id || now.pending !== 1) continue;
      if (pairTransferLeg(db, id) || getRow(db, "transactions", id)?.account_id !== now.account_id) changed++;
    }
    n += changed;
    if (!changed) break;
  }
  return n;
}

export function learnAccountNumber(db: SqlDriver, accountId: string, digits: string | null | undefined, reclaim = false): boolean {
  const d = last4(digits);
  const acc = getRow(db, "accounts", accountId);
  if (!d || !acc || acc.deleted) return false;
  const known = accountNumbers(acc);
  if (known.includes(d)) return false;
  const claims = listRows(db, "accounts", "deleted=0 AND id<>? AND numbers LIKE ?", [accountId, `%"${d}"%`]).filter((a) => accountNumbers(a).includes(d));
  if (claims.some((a) => !reclaim || a.currency === acc.currency)) return false;
  for (const a of claims) save(db, "accounts", { ...a, numbers: JSON.stringify(accountNumbers(a).filter((x) => x !== d)) });
  save(db, "accounts", { ...acc, numbers: JSON.stringify([...known, d]) });
  return true;
}

export function learnFromRow(db: SqlDriver, row: Transaction): void {
  const ref = readBankRef(row.bank_ref);
  if (!ref) return;
  const acc = getRow(db, "accounts", row.account_id);
  const foreign = !row.transfer_id && !!row.entered_currency && row.entered_currency !== acc?.currency;
  if (!foreign) learnAccountNumber(db, row.account_id, ref.own, true);
  const partner = partnerOf(db, row);
  if (partner && ref.other) learnAccountNumber(db, partner.account_id, ref.other);
}

export function approvePending(db: SqlDriver, ids: string[]): number {
  const seen = new Set<string>();
  let n = 0;
  for (const id of ids) {
    const tx = getRow(db, "transactions", id);
    if (!tx || tx.deleted) continue;
    const legs = tx.transfer_id ? listRows(db, "transactions", "deleted=0 AND transfer_id=?", [tx.transfer_id]) : [tx];
    for (const leg of legs) {
      if (seen.has(leg.id)) continue;
      seen.add(leg.id);
      if (leg.pending) { save(db, "transactions", { ...leg, pending: 0 }); n++; }
    }
    for (const leg of legs) learnFromRow(db, { ...leg, pending: 0 });
  }
  return n;
}

export function updateTransfer(db: SqlDriver, transfer_id: string, p: {
  from_account_id: string; to_account_id: string; date: string;
  from_amount_minor: number; to_amount_minor: number; from_currency: string; to_currency: string;
  category_id?: string | null; tag_ids?: string; notes?: string | null; pending?: 0 | 1;
}): { out: Transaction; in: Transaction } | null {
  const legs = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [transfer_id]);
  const outLeg = legs.find((l) => l.amount_minor < 0) ?? legs.find((l) => l.account_id === p.from_account_id);
  const inLeg = legs.find((l) => l !== outLeg);
  if (!outLeg || !inLeg || p.from_account_id === p.to_account_id) return null;
  const cross = p.from_currency !== p.to_currency;
  const rate = cross && p.from_amount_minor > 0 ? p.to_amount_minor / p.from_amount_minor : null;
  const shared = { date: p.date, category_id: p.category_id ?? null, tag_ids: p.tag_ids ?? "[]", notes: p.notes ?? null, pending: p.pending ?? 0 };
  return db.transaction(() => {
    const out = save(db, "transactions", { ...outLeg, ...shared, account_id: p.from_account_id, amount_minor: -p.from_amount_minor,
      entered_amount_minor: cross ? p.to_amount_minor : null, entered_currency: cross ? p.to_currency : null, exchange_rate: rate });
    const inn = save(db, "transactions", { ...inLeg, ...shared, account_id: p.to_account_id, amount_minor: p.to_amount_minor,
      entered_amount_minor: cross ? p.from_amount_minor : null, entered_currency: cross ? p.from_currency : null, exchange_rate: rate ? 1 / rate : null });
    if (!out.pending) { learnFromRow(db, out); learnFromRow(db, inn); }
    return { out, in: inn };
  });
}

export interface Separated { rows: Transaction[] }

export function separateTransfer(db: SqlDriver, transfer_id: string): Separated | null {
  const legs = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [transfer_id]);
  if (!legs.length) return null;
  return db.transaction(() => {
    for (const l of legs) {
      if (l.source === SYNTH_SOURCE) { remove(db, "transactions", l.id); continue; }
      const ref = readBankRef(l.bank_ref);
      save(db, "transactions", {
        ...l, transfer_id: null, pending: 1, entered_amount_minor: null, entered_currency: null, exchange_rate: null,
        bank_ref: ref ? writeBankRef({ ...ref, apart: true }) : l.bank_ref,
      });
    }
    return { rows: legs };
  });
}

export function undoSeparate(db: SqlDriver, s: Separated): void {
  db.transaction(() => { for (const r of s.rows) save(db, "transactions", { ...r, deleted: 0 }); });
}

export type TransferOrigin =
  | { kind: "paired"; numbers: string[] }
  | { kind: "inferred"; bankAccountId: string; workedOutAccountId: string; exchange: boolean };

export function transferOrigin(legs: Transaction[]): TransferOrigin | null {
  const synth = legs.find((l) => l.source === SYNTH_SOURCE);
  const real = legs.find((l) => l.source !== SYNTH_SOURCE && l.bank_ref);
  if (!real) return null;
  if (synth) return { kind: "inferred", bankAccountId: real.account_id, workedOutAccountId: synth.account_id, exchange: !!readBankRef(real.bank_ref)?.fx };
  const numbers = [...new Set(legs.map((l) => readBankRef(l.bank_ref)?.own).filter((x): x is string => !!x))];
  return legs.every((l) => l.bank_ref) ? { kind: "paired", numbers } : null;
}
