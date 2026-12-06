import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const LOCALES = join(import.meta.dir, "..", "locales");
const CYRILLIC = /\p{Script=Cyrillic}/u;
const FOREIGN = /[\p{Script=Latin}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const BRAND_SUFFIX = /^[«("“]?(?:[A-Z][A-Za-z0-9.]*-?|[A-Za-z][A-Za-z0-9.]*['’-])\p{Script=Cyrillic}+[»)"”.,:;!?]*$/u;

function strings(v: unknown, path: string[] = []): [string, string][] {
  if (typeof v === "string") return [[path.join("."), v]];
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => strings(x, [...path, k]));
  return [];
}

export function mixedWords(text: string): string[] {
  const clean = text.replace(/\{\w+\}|<[^>]*>|[{}#]/g, " ");
  return clean.split(/[\s,/]+/).filter((w) => {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(w)) return true;
    if (!CYRILLIC.test(w) || !FOREIGN.test(w)) return false;
    return !BRAND_SUFFIX.test(w);
  });
}

test("a word never mixes alphabets, except a brand with a Cyrillic ending", () => {
  expect(mixedWords("бир азdan кайра")).toEqual(["азdan"]);
  expect(mixedWords("күに <b>{amount}</b>")).toEqual(["күに"]);
  expect(mixedWords("Appleнын ID-си iCloud-дан {count, plural, one {# папкада}}")).toEqual([]);
});

test("Cyrillic translations hold no half-Latin words", () => {
  const found: string[] = [];
  for (const lang of ["uk", "ky"]) {
    for (const file of readdirSync(join(LOCALES, lang)).filter((f) => f.endsWith(".json"))) {
      for (const [key, text] of strings(JSON.parse(readFileSync(join(LOCALES, lang, file), "utf8")))) {
        for (const w of mixedWords(text)) found.push(`${lang}/${file} ${key}: ${w}`);
      }
    }
  }
  expect(found).toEqual([]);
});
