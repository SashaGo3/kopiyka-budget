const DECIMALS: Record<string, number> = { JPY: 0, KRW: 0, HUF: 2, BHD: 3, KWD: 3 };

export function currencyDecimals(currency: string): number {
  return DECIMALS[currency.toUpperCase()] ?? 2;
}

export function toMinor(amount: number, currency: string): number {
  const f = 10 ** currencyDecimals(currency);
  return Math.round(amount * f);
}

export function fromMinor(minor: number, currency: string): number {
  return minor / 10 ** currencyDecimals(currency);
}

export function parseAmount(text: string, currency: string): number | null {
  const cleaned = text.replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d*(\.\d*)?$/.test(cleaned) || cleaned === "" || cleaned === "-") return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return toMinor(n, currency);
}

let defaults = { decimal: ".", grouping: " " };
export function setNumberFormat(f: { decimal: string; grouping: string }): void { defaults = { ...f }; }
export function numberFormat(): { decimal: string; grouping: string } { return defaults; }

export function formatMinor(minor: number, currency: string, opts: { sign?: boolean; grouping?: string; decimal?: string } = {}): string {
  const d = currencyDecimals(currency);
  const neg = minor < 0;
  const abs = Math.abs(minor).toString().padStart(d + 1, "0");
  const int = d ? abs.slice(0, -d) : abs;
  const frac = d ? abs.slice(-d) : "";
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, opts.grouping ?? defaults.grouping);
  const body = frac ? `${grouped}${opts.decimal ?? defaults.decimal}${frac}` : grouped;
  const sign = neg ? "-" : opts.sign ? "+" : "";
  return `${sign}${body}`;
}

export function convertMinor(minor: number, from: string, to: string, rate: number): number {
  return toMinor(fromMinor(minor, from) * rate, to);
}

export function sumInBase(totals: { currency: string; minor: number }[], base: string, rateFor: (from: string, to: string) => number | null): { minor: number; missing: string[] } {
  let sum = 0; const missing: string[] = [];
  for (const t of totals) {
    if (t.currency === base) { sum += t.minor; continue; }
    const r = rateFor(t.currency, base);
    if (r === null) { missing.push(t.currency); continue; }
    sum += convertMinor(t.minor, t.currency, base, r);
  }
  return { minor: Math.round(sum), missing };
}

export function oneCurrency(
  groups: { currency: string; minor: number }[][],
  base: string,
  rateFor: (from: string, to: string) => number | null,
): { currency: string; missing: string[]; totals: { minor: number; approx: boolean; converted: { currency: string; minor: number }[] }[] } {
  const currencies = [...new Set(groups.flat().map((g) => g.currency))];
  const currency = currencies.length <= 1 ? currencies[0] ?? base : base;
  const missing = new Set<string>();
  const totals = groups.map((g) => {
    if (currency !== base) return { minor: g.reduce((a, x) => a + x.minor, 0), approx: false, converted: [] };
    const sum = sumInBase(g, base, rateFor);
    for (const m of sum.missing) missing.add(m);
    const converted = g.filter((x) => x.currency !== currency);
    return { minor: sum.minor, approx: converted.length > 0, converted };
  });
  return { currency, missing: [...missing], totals };
}

export function rowIsIncome(t: { amount_minor: number; entered_amount_minor?: number | null }): boolean {
  if (t.amount_minor !== 0) return t.amount_minor > 0;
  return (t.entered_amount_minor ?? 0) >= 0;
}
