export interface SearchEntry {
  text: string;
  words: string[];
  amounts: number[];
}

export type SearchToken = { kind: "text"; text: string } | { kind: "number"; minor: number | null; whole: string };

export function searchText(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/['’ʼ`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function searchEntry(fields: (string | null | undefined)[], amounts: (number | null | undefined)[]): SearchEntry {
  const text = searchText(fields.filter(Boolean).join(" "));
  return { text, words: text ? [...new Set(text.split(" "))] : [], amounts: amounts.filter((a): a is number => a != null).map(Math.abs) };
}

const NUMBER = /^[-+]?(\d+)(?:[.,](\d{1,2}))?$/;

export function searchTokens(q: string): SearchToken[] {
  const out: SearchToken[] = [];
  for (const raw of q.trim().split(/\s+/)) {
    if (!raw) continue;
    const n = NUMBER.exec(raw);
    if (n) { out.push({ kind: "number", whole: n[1]!, minor: n[2] !== undefined ? Number(n[1]) * 100 + Number(n[2]!.padEnd(2, "0")) : null }); continue; }
    for (const w of searchText(raw).split(" ")) if (w) out.push({ kind: "text", text: w });
  }
  return out;
}

function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur.push(v); if (v < best) best = v;
    }
    if (best > max) return false;
    prev2 = prev; prev = cur;
  }
  return prev[b.length]! <= max;
}

function textFound(e: SearchEntry, token: string): boolean {
  if (e.text.includes(token)) return true;
  if (token.length < 4) return false;
  const max = token.length >= 8 ? 2 : 1;
  return e.words.some((w) => w.length >= token.length - max &&
    (within(token, w.slice(0, token.length), max) || within(token, w.slice(0, token.length + 1), max) || within(token, w.slice(0, token.length - 1), max)));
}

function numberFound(e: SearchEntry, t: Extract<SearchToken, { kind: "number" }>): boolean {
  if (t.minor !== null) return e.amounts.includes(t.minor);
  if (e.amounts.some((a) => String(Math.floor(a / 100)).startsWith(t.whole))) return true;
  return e.words.some((w) => w.startsWith(t.whole));
}

export function searchMatches(e: SearchEntry, tokens: SearchToken[]): boolean {
  return tokens.every((t) => (t.kind === "number" ? numberFound(e, t) : textFound(e, t.text)));
}
