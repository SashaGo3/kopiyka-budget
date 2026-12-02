/**
 * The three figures of a transfer on the transfer sheet: what leaves one account, what reaches the
 * other, and the rate between them (destination units per source unit). Any of the three can be
 * typed, and the rule is the one a bank statement follows: **the two typed last stand, and the third
 * is worked out from them.**
 *
 * - Sent and received typed: both stand exactly as typed, and the rate is what they imply. A bank's
 *   own conversion, or a fee taken on the way, is the truth of what happened.
 * - An amount and the rate typed: the other amount follows at that rate — your own rate, typed
 *   because the one the app fetched is only approximate.
 * - One amount typed: the other follows at the market rate (1 for one currency), or stays unknown
 *   (null) when there is none — never invented.
 *
 * `typed` lists the fields in the order they were last edited, oldest first; only the last two count.
 */
export type Side = "from" | "to";
export type TransferField = Side | "rate";

export interface TransferFigures {
  from: number | null;
  to: number | null;
  rate: number | null;
  /** Where the rate came from: typed by hand, implied by two typed amounts, or the market's. */
  rateFrom: "typed" | "implied" | "market" | null;
}

export function solveTransfer(o: { from: number | null; to: number | null; rate: number | null; typed: TransferField[]; market: number | null }): TransferFigures {
  const ok = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;
  const lead = new Set(o.typed.slice(-2));
  const from = lead.has("from") ? o.from : null;
  const to = lead.has("to") ? o.to : null;
  const rate = lead.has("rate") && ok(o.rate) ? o.rate : null;
  if (lead.has("from") && lead.has("to")) {
    const both = ok(from) && ok(to);
    return { from, to, rate: both ? to / from : null, rateFrom: both ? "implied" : null };
  }
  if (lead.has("rate")) {
    if (lead.has("from")) return { from, to: ok(from) && rate ? round2(from * rate) : null, rate, rateFrom: rate ? "typed" : null };
    if (lead.has("to")) return { from: ok(to) && rate ? round2(to / rate) : null, to, rate, rateFrom: rate ? "typed" : null };
    return { from: null, to: null, rate, rateFrom: rate ? "typed" : null };
  }
  const market = ok(o.market) ? o.market : null;
  if (lead.has("from")) return { from, to: ok(from) && market ? round2(from * market) : null, rate: market, rateFrom: market ? "market" : null };
  if (lead.has("to")) return { from: ok(to) && market ? round2(to / market) : null, to, rate: market, rateFrom: market ? "market" : null };
  return { from: null, to: null, rate: market, rateFrom: market ? "market" : null };
}

/** Make `field` the most recently edited one (it moves to the end of the list). */
export function touchField(typed: TransferField[], field: TransferField): TransferField[] {
  return [...typed.filter((f) => f !== field), field];
}

/** To the cent, as the sheet shows money (toMinor rounds again for currencies without cents). */
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
