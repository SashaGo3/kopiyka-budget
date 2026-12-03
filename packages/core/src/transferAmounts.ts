export type Side = "from" | "to";
export type TransferField = Side | "rate";

export interface TransferFigures {
  from: number | null;
  to: number | null;
  rate: number | null;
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

export function touchField(typed: TransferField[], field: TransferField): TransferField[] {
  return [...typed.filter((f) => f !== field), field];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
