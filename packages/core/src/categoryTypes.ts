import { LANGUAGES } from "@kopiyka/i18n/generated";
import { CATEGORY_PRESET, FORMER_PRESET_NAMES, presetDescription, presetKey, presetName } from "./presetData";
import type { SqlDriver } from "./db";
import { archivedCategoryIds, folderIds, listRows } from "./repo";
import { shopType } from "./shops";
import { normalizeName } from "./logos";

export const EXTRA_CATEGORY_TYPES: { key: string; icon: string; folder: string }[] = [
  { key: "transport.bike", icon: "bicycle", folder: "transport" },
  { key: "personal.cash", icon: "banknote", folder: "personal" },
];

export const CATEGORY_TYPES: { folder: string; kind: "expense" | "income"; types: { key: string; icon: string }[] }[] = CATEGORY_PRESET.map((f) => ({
  folder: f.key,
  kind: f.kind,
  types: [
    ...f.categories.map((c) => ({ key: presetKey(f.key, c.key), icon: c.icon })),
    ...EXTRA_CATEGORY_TYPES.filter((x) => x.folder === f.key).map((x) => ({ key: x.key, icon: x.icon })),
  ],
}));

const KNOWN = new Set(CATEGORY_TYPES.flatMap((g) => g.types.map((t) => t.key)));
export const NO_TYPE = "none";

export function isCategoryType(key: string | null | undefined): key is string { return !!key && KNOWN.has(key); }

export function categoryTypeName(key: string, lang: string): string { return presetName(key, lang) ?? key; }
export function categoryTypeIcon(key: string): string { return CATEGORY_TYPES.flatMap((g) => g.types).find((t) => t.key === key)?.icon ?? "tag.fill"; }

type Typed = { type?: string | null; preset?: string | null };

function statedTypes(raw: string | null | undefined): string[] | null {
  if (raw == null || raw === "") return null;
  if (raw === NO_TYPE) return [];
  if (raw.startsWith("[")) {
    try { const v = JSON.parse(raw); return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && KNOWN.has(x)))] : null; } catch { return null; }
  }
  return KNOWN.has(raw) ? [raw] : null;
}

export function categoryTypes(c: Typed): string[] {
  return statedTypes(c.type) ?? (isCategoryType(c.preset) ? [c.preset] : []);
}

export function typeIsStated(c: Typed): boolean { return statedTypes(c.type) !== null; }

export function typesToStore(types: string[], preset: string | null | undefined, chosen = false): string | null {
  const list = [...new Set(types.filter((x) => KNOWN.has(x)))];
  if (isCategoryType(preset) && list.length === 1 && list[0] === preset) return null;
  if (!list.length && !isCategoryType(preset) && !chosen) return null;
  return JSON.stringify(list);
}

let words: { key: string; names: Set<string>; phrases: string[]; own: Set<string> }[] | null = null;
function typeWords() {
  if (words) return words;
  words = [...KNOWN].map((key) => {
    const names = new Set<string>();
    const phrases: string[] = [];
    for (const l of LANGUAGES) {
      const n = presetName(key, l.code);
      if (n) names.add(normalizeName(n));
      const d = presetDescription(key, l.code);
      if (d) for (const p of d.split(",")) { const w = normalizeName(p); if (w.length >= 3) phrases.push(w); }
    }
    for (const f of FORMER_PRESET_NAMES[key] ?? []) names.add(normalizeName(f));
    const own = new Set<string>();
    for (const n of [...names]) {
      phrases.push(n);
      for (const w of n.split(" ")) if (w.length >= 4) { phrases.push(w); own.add(w); }
    }
    for (const n of names) own.add(n);
    return { key, names, phrases, own };
  });
  return words;
}

const hasWord = (hay: string, w: string) => (` ${hay} `).includes(` ${w} `);

export function suggestCategoryTypes(name: string, kind: "expense" | "income" = "expense", folder?: string | null): string[] {
  const own = typesForName(name, kind);
  if (!folder) return own;
  const { groups: near, broad } = folderGroups(folder, kind);
  if (!near.size) return own;
  if (own.length) { const inside = own.filter((k) => near.has(k.split(".")[0]!)); return inside.length ? inside : own; }
  if (broad) return [];
  const fromFolder = typesForName(folder, kind);
  return fromFolder.length === 1 ? fromFolder : [];
}

function folderGroups(folder: string, kind: "expense" | "income"): { groups: Set<string>; broad: boolean } {
  const n = normalizeName(folder);
  const out = new Set<string>();
  for (const g of CATEGORY_TYPES) {
    if (g.kind !== kind) continue;
    const names = [...LANGUAGES.map((l) => presetName(g.folder, l.code)), ...(FORMER_PRESET_NAMES[g.folder] ?? [])];
    if (names.some((x) => x && normalizeName(x) === n)) out.add(g.folder);
  }
  if (out.size) return { groups: out, broad: true };
  for (const k of typesForName(folder, kind)) out.add(k.split(".")[0]!);
  return { groups: out, broad: false };
}

function typesForName(name: string, kind: "expense" | "income"): string[] {
  const n = normalizeName(name);
  if (!n) return [];
  const inKind = new Set(CATEGORY_TYPES.filter((g) => g.kind === kind).flatMap((g) => g.types.map((t) => t.key)));
  const all = typeWords().filter((t) => inKind.has(t.key));
  const exact = all.find((t) => t.names.has(n));
  if (exact) return [exact.key];
  const byWord = new Map<string, { key: string; own: boolean }[]>();
  for (const t of all) for (const p of t.phrases) {
    if (hasWord(n, p) || hasWord(p, n)) byWord.set(p, [...(byWord.get(p) ?? []), { key: t.key, own: t.own.has(p) }]);
  }
  const hits = new Map<string, number>();
  for (const [p, list] of byWord) {
    const keep = list.some((x) => x.own) ? list.filter((x) => x.own) : list;
    const score = p === n ? 1000 : p.length;
    for (const x of keep) if (score > (hits.get(x.key) ?? 0)) hits.set(x.key, score);
  }
  const sure = [...hits].filter(([, v]) => v >= 1000);
  if (sure.length) return sure.map(([k]) => k).slice(0, 3);
  if (hits.size) return [...hits].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  const shop = shopType(name);
  return shop && inKind.has(shop) ? [shop] : [];
}

const payeeKey = (p: string | null | undefined) => (p ? normalizeName(p).split(" ").filter((w) => !/\d/.test(w)).join(" ") : "");

export function suggestTypesFromHistory(db: SqlDriver, since?: string): Map<string, string[]> {
  return new Map([...historySuggestions(db, since)].map(([id, h]) => [id, h.types]));
}

export type HistoryEvidence = {
  types: string[];
  payees: string[];
  like: string | null;
  votes: number;
};

export function historySuggestions(db: SqlDriver, since: string = new Date(Date.now() - 730 * 86_400_000).toISOString()): Map<string, HistoryEvidence> {
  const cats = listRows(db, "categories", "deleted=0");
  const kindOf = new Map(cats.map((c) => [c.id, c.kind]));
  const typed = new Map(cats.map((c) => [c.id, categoryTypes(c)]).filter(([, t]) => (t as string[]).length) as [string, string[]][]);
  const rows = db.all<{ category_id: string; payee: string | null; notes: string | null; bank_note: string | null }>(
    `SELECT category_id, payee, notes, bank_note FROM transactions
     WHERE deleted=0 AND category_id IS NOT NULL AND transfer_id IS NULL AND person_id IS NULL AND date>=?`, [since]);

  const filed = new Map<string, Map<string, Set<string>>>();
  for (const r of rows) {
    const k = payeeKey(r.payee), ts = typed.get(r.category_id);
    if (!k || !ts) continue;
    const m = filed.get(k) ?? new Map<string, Set<string>>();
    for (const ty of ts) m.set(ty, (m.get(ty) ?? new Set()).add(r.category_id));
    filed.set(k, m);
  }
  const ownVote = (k: string, self: string): { type: string; category: string } | null => {
    const m = filed.get(k);
    if (!m) return null;
    const others = [...m].map(([ty, ids]) => [ty, [...ids].filter((id) => id !== self)] as const).filter(([, ids]) => ids.length);
    return others.length === 1 ? { type: others[0]![0], category: others[0]![1][0]! } : null;
  };

  type Vote = { n: number; own: number; payees: Map<string, number>; like: Map<string, number> };
  const per = new Map<string, { total: number; spoken: number; votes: Map<string, Vote> }>();
  for (const r of rows) {
    const e = per.get(r.category_id) ?? { total: 0, spoken: 0, votes: new Map() };
    per.set(r.category_id, e);
    e.total++;
    const k = payeeKey(r.payee) || payeeKey(r.bank_note);
    if (!k) continue;
    e.spoken++;
    const own = ownVote(k, r.category_id);
    const ty = own?.type ?? shopType(r.payee, r.bank_note, r.notes);
    if (!ty) continue;
    const v = e.votes.get(ty) ?? { n: 0, own: 0, payees: new Map(), like: new Map() };
    v.n++;
    const shown = (r.payee || r.bank_note || "").trim();
    if (shown) v.payees.set(shown, (v.payees.get(shown) ?? 0) + 1);
    if (own) { v.own++; v.like.set(own.category, (v.like.get(own.category) ?? 0) + 1); }
    e.votes.set(ty, v);
  }
  const most = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const out = new Map<string, HistoryEvidence>();
  for (const [id, e] of per) {
    const kind = kindOf.get(id) ?? "expense";
    const inKind = new Set(CATEGORY_TYPES.filter((g) => g.kind === kind).flatMap((g) => g.types.map((t) => t.key)));
    const ranked = [...e.votes].filter(([k]) => inKind.has(k)).sort((a, b) => b[1].n - a[1].n);
    const top = ranked[0];
    if (!top) continue;
    const known = ranked.reduce((a, [, v]) => a + v.n, 0);
    const [type, v] = top;
    const enough = v.n >= 2 && v.n >= known * 0.6 && v.n >= e.spoken * 0.4;
    const broad = v.own > 0 || v.n >= e.total * 0.4;
    if (enough && broad) out.set(id, { types: [type], payees: most(v.payees), like: most(v.like)[0] ?? null, votes: v.n });
  }
  return out;
}

type Cat = { id: string; parent_id: string | null; archived: 0 | 1; kind: "expense" | "income"; type?: string | null; preset?: string | null };

export function categoriesOfType<T extends Cat>(cats: T[], type: string): T[] {
  const folders = folderIds(cats), gone = archivedCategoryIds(cats);
  return cats.filter((c) => !folders.has(c.id) && !gone.has(c.id) && categoryTypes(c).includes(type));
}

export function categoryForShop(db: SqlDriver, ...names: (string | null | undefined)[]): string | null {
  const type = shopType(...names);
  if (!type) return null;
  const hits = categoriesOfType(listRows(db, "categories", "deleted=0", [], "sort, name"), type);
  if (hits.length <= 1) return hits[0]?.id ?? null;
  const width = (c: (typeof hits)[number]) => categoryTypes(c).length;
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const uses = new Map(db.all<{ category_id: string; n: number }>(
    `SELECT category_id, COUNT(*) AS n FROM transactions WHERE deleted=0 AND date>=? AND category_id IN (${hits.map(() => "?").join(",")}) GROUP BY category_id`,
    [since, ...hits.map((h) => h.id)]).map((r) => [r.category_id, r.n]));
  return [...hits].sort((a, b) => width(a) - width(b) || (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0))[0]!.id;
}

export const PLACELESS_TYPES: readonly string[] = [
  "transport.parking", "transport.taxi", "transport.publicTransport", "transport.bike", "personal.cash",
  "home.rent", "home.utilities", "home.internet",
  "bills.subscriptions", "bills.insurance", "bills.taxes", "bills.fees", "bills.services",
  "personal.charity", "fun.travel",
  "savings.savings", "savings.investments",
  "income.salary", "income.freelance", "income.gifts", "income.other",
];
const PLACELESS = new Set(PLACELESS_TYPES);
export function isPlaceless(c: Typed): boolean { const ts = categoryTypes(c); return ts.length > 0 && ts.every((x) => PLACELESS.has(x)); }
