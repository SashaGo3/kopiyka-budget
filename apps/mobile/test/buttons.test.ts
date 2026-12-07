/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..", "src");

const ROW_CONTENT = new Set([
  "title", "sub", "name", "before", "after", "hitName", "hitSub", "header", "folder", "line", "lineText",
  "place", "text", "budgetName", "legendName", "amount", "rowSub", "optText",
  "catText", "itemsText", "noteText",
]);

const PENDING = new Set<string>([]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

function pressables(src: string, tag = "Pressable"): { line: number; body: string }[] {
  const out: { line: number; body: string }[] = [];
  const open = new RegExp(`<${tag}\\b`, "g");
  let m: RegExpExecArray | null;
  while ((m = open.exec(src))) {
    const tags = new RegExp(`<${tag}\\b|</${tag}>`, "g");
    tags.lastIndex = m.index;
    let depth = 0;
    let t: RegExpExecArray | null;
    while ((t = tags.exec(src))) {
      depth += t[0].startsWith("</") ? -1 : 1;
      if (depth === 0) { out.push({ line: src.slice(0, m.index).split("\n").length, body: src.slice(m.index, t.index) }); break; }
    }
  }
  return out;
}

const styleName = (attrs: string) => attrs.match(/style=\{\[?\s*styles\.(\w+)/)?.[1] ?? null;

describe("button labels", () => {
  test("never truncate with an ellipsis", () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      if (PENDING.has(relative(SRC, file))) continue;
      const src = readFileSync(file, "utf8");
      for (const { line, body } of pressables(src)) {
        const own = body[0] + body.slice(1).replace(/<Pressable\b[\s\S]*?<\/Pressable>/g, "");
        for (const tag of own.matchAll(/<Text\b([^>]*)>/g)) {
          const attrs = tag[1]!;
          if (!/\bnumberOfLines\b|\bellipsizeMode\b/.test(attrs)) continue;
          const name = styleName(attrs);
          if (name && ROW_CONTENT.has(name)) continue;
          offenders.push(`${relative(SRC, file)}:${line} <Text${attrs.slice(0, 80)}…>`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("ButtonText is the only place ellipsizeMode is set, and only to clip", () => {
    const offenders = files(SRC).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/ellipsizeMode="(\w+)"/g)]
        .filter((m) => m[1] !== "clip")
        .map(() => relative(SRC, file)));
    expect(offenders).toEqual([]);
  });

  test("a centred label on a tappable goes through ButtonText, so a long word shrinks instead of splitting", () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      const src = readFileSync(file, "utf8");
      const centred = new Set([...src.matchAll(/^\s*(\w+): \{[^\n]*textAlign: "center"[^\n]*\}/gm)].map((m) => m[1]));
      for (const tag of ["Pressable", "Tap", "Raised", "PressCard", "DockTarget"]) {
        for (const { line, body } of pressables(src, tag)) {
          for (const x of body.matchAll(/<(?:Animated\.)?Text\b[^>]*?style=\{\[?\s*styles\.(\w+)/g)) {
            if (centred.has(x[1]!)) offenders.push(`${relative(SRC, file)}:${line} ${tag} styles.${x[1]}`);
          }
        }
      }
    }
    expect([...new Set(offenders)]).toEqual([]);
  });
});
