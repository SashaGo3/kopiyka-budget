import { AppState } from "react-native";
import { approvePending, claimRecurring, convertWaitingCharges, createTransaction, endFinishedTrips, fillPending, getRow, jsonIds, listRows, pairTransferLeg, pairTransferLegs, payeeHistory, payeeOptions, photoInUse, remove, samePaymentSince, save, suggestCategoryAt, withTripTag, writeBankRef, type PairOutcome } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, notifyChange } from "@/store";
import { KPBridge, type NativeWrite } from "./bridge";
import { localIso, todayLocal } from "./dates";
import { waitDefaultDays } from "./settings";
import { acctName } from "./names";
import { deletePhoto } from "./photos";
import { incomingEnded, incomingLanded, incomingStarted, syncIncoming } from "./incoming";

export function pendingCount(): number {
  return db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted=0 AND pending=1`)?.n ?? 0;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function transferReply(p: PairOutcome): Record<string, unknown> {
  if (!p) return {};
  if (p.kind === "duplicate") return { duplicate: true };
  const legs = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [p.transfer_id]);
  const out = legs.find((l) => l.amount_minor < 0), into = legs.find((l) => l.amount_minor > 0);
  const name = (accountId: string | undefined) => { const a = accountId ? getRow(db, "accounts", accountId) : null; return a ? acctName(a) : ""; };
  return { transfer: { kind: p.kind, id: p.transfer_id, from: name(out?.account_id), to: name(into?.account_id) } };
}

async function apply(w: NativeWrite): Promise<Record<string, unknown>> {
  switch (w.op) {
    case "addTransaction": {
      const id = String(w.id);
      if (getRow(db, "transactions", id)) return {};
      incomingLanded(str(w.incoming));
      let paired: PairOutcome = null;
      mutate((d) => {
        const row = createTransaction(d, {
          id, account_id: String(w.account_id), date: str(w.date) ?? localIso(), amount_minor: Number(w.amount_minor),
          category_id: str(w.category_id), payee: str(w.payee), notes: str(w.note), bank_note: str(w.bank_note),
          tag_ids: JSON.stringify(withTripTag(d, Array.isArray(w.tag_ids) ? w.tag_ids.map(String) : [])),
          pending: w.pending ? 1 : 0, lat: num(w.lat), lon: num(w.lon), place: str(w.place), source: str(w.source),
          entered_amount_minor: num(w.entered_amount_minor), entered_currency: str(w.entered_currency), exchange_rate: num(w.exchange_rate),
          bank_ref: writeBankRef({ own: str(w.bank_own), other: str(w.bank_other), balance: num(w.bank_balance), fx: { minor: num(w.bank_fx_minor), currency: str(w.bank_fx_currency) } }),
        });
        claimRecurring(d, row, { today: todayLocal(), waitDefault: waitDefaultDays() });
        if (!getRow(d, "transactions", id)?.recurring_id) paired = pairTransferLeg(d, id);
        if (paired?.kind === "inferred") pairTransferLegs(d);
      });
      const now = getRow(db, "transactions", id);
      const acc = now && now.account_id !== String(w.account_id) ? getRow(db, "accounts", now.account_id) : null;
      const moved = acc && now ? { moved: { account: acctName(acc), currency: acc.currency, amount_minor: now.amount_minor } } : {};
      return { pending: pendingCount(), ...moved, ...transferReply(paired) };
    }
    case "delete": {
      const row = getRow(db, "transactions", String(w.id));
      mutate((d) => remove(d, "transactions", String(w.id)));
      if (row?.photo && !photoInUse(db, row.photo, row.id)) deletePhoto(row.photo);
      return {};
    }
    case "approve":
      mutate((d) => {
        const row = getRow(d, "transactions", String(w.id));
        if (!row || row.deleted) return;
        const cat = str(w.category_id);
        const add = Array.isArray(w.tag_ids) ? w.tag_ids.map(String) : [];
        const tags = [...new Set([...jsonIds(row.tag_ids), ...add])];
        if (cat && !row.transfer_id) save(d, "transactions", { ...row, category_id: cat, debt_id: null, ...(add.length ? { tag_ids: JSON.stringify(tags) } : {}) });
        approvePending(d, [row.id]);
      });
      return { pending: pendingCount() };
    case "updatePlace":
      mutate((d) => {
        const row = getRow(d, "transactions", String(w.id));
        if (row && !row.deleted && !row.place) save(d, "transactions", { ...row, place: String(w.place) });
      });
      return {};
    case "suggest": {
      const hit = suggestCategoryAt(db, { lat: Number(w.lat), lon: Number(w.lon), place: str(w.place) });
      return hit ? { category_id: hit.category_id, place: hit.place } : {};
    }
    case "payee":
    case "payment": {
      const amount = w.op === "payment" ? { amount_minor: Number(w.amount_minor), account_id: String(w.account_id) } : null;
      const hist = payeeHistory(db, str(w.payee), str(w.note), amount);
      const reply: Record<string, unknown> = {
        category_id: hist.category_id ?? undefined, tag_ids: hist.tag_ids,
        place: hist.place ?? undefined, lat: hist.lat ?? undefined, lon: hist.lon ?? undefined,
        match: hist.match ?? undefined,
        by_amount: hist.by_amount ?? undefined,
        variants: hist.by_amount === "sure" ? 1 : payeeOptions(db, str(w.payee), str(w.note)).length,
      };
      if (w.op === "payment") {
        const sinceIso = localIso(new Date(Date.now() - Math.max(1, Number(w.within_minutes) || 1) * 60_000));
        const t = samePaymentSince(db, { account_id: String(w.account_id), amount_minor: Number(w.amount_minor), sinceIso });
        if (t) reply.twin = { id: t.id, payee: t.payee, place: t.place, category_id: t.category_id, pending: t.pending };
      }
      return reply;
    }
    case "incoming":
      if (w.state === "start") incomingStarted(String(w.token), num(w.started) ?? undefined);
      else incomingEnded(String(w.token));
      return {};
    case "fillIn": {
      mutate((d) => fillPending(d, String(w.id), {
        payee: str(w.payee), place: str(w.place), category_id: str(w.category_id),
        tag_ids: Array.isArray(w.tag_ids) ? w.tag_ids.map(String) : null, lat: num(w.lat), lon: num(w.lon),
      }, w.confirm === true));
      return {};
    }
    default:
      throw new Error(`Unknown native write: ${String(w.op)}`);
  }
}

function sweep(): void {
  try {
    if (db.transaction(() => pairTransferLegs(db) + endFinishedTrips(db, todayLocal())) > 0) notifyChange();
  } catch { }
  convertSoon();
}

let converting = false;
function convertSoon(): void {
  if (converting) return;
  converting = true;
  convertWaitingCharges(db, todayLocal())
    .then((n) => { if (n > 0) notifyChange(); }, () => {})
    .finally(() => { converting = false; });
}

export function installNativeWrites(): () => void {
  sweep();
  syncIncoming(KPBridge.incomingReadings());
  const appState = AppState.addEventListener("change", (s) => { if (s === "active") { syncIncoming(KPBridge.incomingReadings()); sweep(); } });
  const off = KPBridge.onNativeWrite((w) => {
    void apply(w).then(
      (reply) => { KPBridge.finishNativeWrite(w.request, true, null, reply); if (w.op === "addTransaction") convertSoon(); },
      (e: unknown) => KPBridge.finishNativeWrite(w.request, false, e instanceof Error ? e.message : String(e)),
    );
  });
  return () => { off(); appState.remove(); };
}
