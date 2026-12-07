import { fromMinor } from "./money";

export function shopName(raw: string | null | undefined): string {
  let s = (raw ?? "").replace(/\+?\d[\d\s-]{7,}\d/g, " ");
  s = s.replace(/\s+/g, " ").replace(/\s+([,.;])/g, "$1").replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim();
  if (!s) return (raw ?? "").trim();
  if (/\p{Ll}/u.test(s)) return s;
  return s.replace(/[\p{L}][\p{L}'’]*/gu, (word, at: number) => {
    const next = s[at + word.length];
    if (next === "." ) return word[0]! + word.slice(1).toLocaleLowerCase();
    if (word.length <= 2) return word;
    if (word.length === 3 && !(/^[A-Z]+$/.test(word) && /[AEIOUY]/.test(word))) return word;
    return word[0]! + word.slice(1).toLocaleLowerCase();
  });
}

export function rateBetween(aMinor: number, aCurrency: string, bMinor: number, bCurrency: string): { from: string; to: string; rate: number } | null {
  const a = Math.abs(fromMinor(aMinor, aCurrency)), b = Math.abs(fromMinor(bMinor, bCurrency));
  if (!a || !b || aCurrency === bCurrency) return null;
  return b / a >= 1 ? { from: aCurrency, to: bCurrency, rate: b / a } : { from: bCurrency, to: aCurrency, rate: a / b };
}
