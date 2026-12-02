import { fromMinor } from "./money";

/**
 * Display-only tidying of what a bank prints for a shop: "DR. MAX ONLINE, +48717119888" reads as
 * "Dr. Max Online". Nothing is written back — the stored `payee` and `bank_note` stay exactly what
 * the bank said (DATA.md rule 20), and matching keeps reading them.
 *
 * - phone numbers and the punctuation left beside them are dropped;
 * - a name the bank shouted (no lower-case letter at all) is put in title case, except short
 *   acronyms: two letters or fewer, or three that are not a Latin word with a vowel ("BP", "KFC", "АТБ");
 * - a name with lower case in it was written by a person and is left as it is.
 */
export function shopName(raw: string | null | undefined): string {
  let s = (raw ?? "").replace(/\+?\d[\d\s-]{7,}\d/g, " ");
  s = s.replace(/\s+/g, " ").replace(/\s+([,.;])/g, "$1").replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim();
  if (!s) return (raw ?? "").trim();
  if (/\p{Ll}/u.test(s)) return s;
  return s.replace(/[\p{L}][\p{L}'’]*/gu, (word, at: number) => {
    const next = s[at + word.length];
    if (next === "." ) return word[0]! + word.slice(1).toLocaleLowerCase();   // DR. → Dr.
    if (word.length <= 2) return word;
    // Three Latin letters with a vowel read as a word ("MAX"); otherwise an acronym ("KFC", "АТБ").
    if (word.length === 3 && !(/^[A-Z]+$/.test(word) && /[AEIOUY]/.test(word))) return word;
    return word[0]! + word.slice(1).toLocaleLowerCase();
  });
}

/**
 * The rate two amounts imply, said the readable way round: "1 USD = 4.16 PLN", never "1 PLN =
 * 0.24 USD". Worked out from the amounts themselves (DATA.md rule 6: the stored rate is always what
 * the two imply), so it reads the same on a transfer's either leg. Null when either amount is zero.
 */
export function rateBetween(aMinor: number, aCurrency: string, bMinor: number, bCurrency: string): { from: string; to: string; rate: number } | null {
  const a = Math.abs(fromMinor(aMinor, aCurrency)), b = Math.abs(fromMinor(bMinor, bCurrency));
  if (!a || !b || aCurrency === bCurrency) return null;
  return b / a >= 1 ? { from: aCurrency, to: bCurrency, rate: b / a } : { from: bCurrency, to: aCurrency, rate: a / b };
}
