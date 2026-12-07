import { pluralCategory } from "./plurals";

export type Part = string | [0, string] | [1] | [2, string, Record<string, Msg>] | [3, string, Record<string, Msg>] | [4, string, Msg];
export type Msg = string | Part[];
export type Catalog = Record<string, Msg>;
export type Vars = Record<string, string | number | undefined | null>;

export { pluralCategory, hasPluralRule, CATEGORIES, type PluralCategory } from "./plurals";

export function formatNumber(lang: string, n: number): string {
  try { return new Intl.NumberFormat(lang).format(n); } catch { return String(n); }
}

const decimals = new Map<string, string>();
function decimalMark(lang: string): string {
  let d = decimals.get(lang);
  if (d === undefined) { d = formatNumber(lang, 1.5).replace(/\d/g, "") || "."; decimals.set(lang, d); }
  return d;
}

function formatPound(lang: string, pound: number | string): string {
  if (typeof pound === "number") return formatNumber(lang, pound);
  return /^-?\d+\.\d+$/.test(pound) ? pound.replace(".", decimalMark(lang)) : pound;
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function pickCase(lang: string, cases: Record<string, Msg>, value: unknown): Msg {
  const n = typeof value === "number" ? value : Number(value);
  const exact = cases[`=${n}`];
  if (exact !== undefined) return exact;
  return cases[pluralCategory(lang, Number.isFinite(n) ? (typeof value === "string" ? value : n) : 0)] ?? cases.other!;
}

export type Segment = string | { tag: string; children: Segment[] };

export function formatParts(lang: string, msg: Msg, vars: Vars = {}, pound: number | string | null = null): Segment[] {
  if (typeof msg === "string") return [msg];
  const out: Segment[] = [];
  const push = (s: Segment) => {
    if (typeof s === "string" && typeof out[out.length - 1] === "string") out[out.length - 1] += s;
    else out.push(s);
  };
  for (const p of msg) {
    if (typeof p === "string") { push(p); continue; }
    switch (p[0]) {
      case 0: { const v = vars[p[1]]; push(v === undefined || v === null ? "" : String(v)); break; }
      case 1: push(pound === null ? "" : formatPound(lang, pound)); break;
      case 2: {
        const v = vars[p[1]];
        const n = typeof v === "number" ? v : Number(v ?? 0);
        const shown = typeof v === "string" && Number.isFinite(n) ? v.trim() : n;
        for (const s of formatParts(lang, pickCase(lang, p[2], v ?? 0), vars, shown)) push(s);
        break;
      }
      case 3: {
        const v = String(vars[p[1]] ?? "");
        for (const s of formatParts(lang, own(p[2], v) ? p[2][v]! : p[2].other!, vars, pound)) push(s);
        break;
      }
      case 4: out.push({ tag: p[1], children: formatParts(lang, p[2], vars, pound) }); break;
    }
  }
  return out;
}

function flatten(parts: Segment[]): string {
  let s = "";
  for (const p of parts) s += typeof p === "string" ? p : flatten(p.children);
  return s;
}

export function formatToString(lang: string, msg: Msg, vars?: Vars): string {
  return typeof msg === "string" ? msg : flatten(formatParts(lang, msg, vars));
}

export function createTranslator(opts: {
  source: string;
  catalog: (lang: string) => Catalog | null;
  onMissing?: (key: string, lang: string) => void;
}) {
  const lookup = (lang: string, key: string): { lang: string; msg: Msg } => {
    const own = opts.catalog(lang)?.[key];
    if (own !== undefined) return { lang, msg: own };
    opts.onMissing?.(key, lang);
    const src = opts.catalog(opts.source)?.[key];
    return src !== undefined ? { lang: opts.source, msg: src } : { lang, msg: key };
  };
  return {
    has: (lang: string, key: string) => opts.catalog(lang)?.[key] !== undefined,
    string: (lang: string, key: string, vars?: Vars) => { const m = lookup(lang, key); return formatToString(m.lang, m.msg, vars); },
    parts: (lang: string, key: string, vars?: Vars) => { const m = lookup(lang, key); return formatParts(m.lang, m.msg, vars); },
  };
}
