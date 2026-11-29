/// <reference types="bun" />
/**
 * Two layout mistakes that pass every typecheck and only show on a phone (DESIGN.md rules 7 and 8).
 *
 * 1. **A card's rows bring their own inset.** `Card` has no padding: `Row`, `ToggleRow` and the other
 *    row components add it. A hand-built row — a `View`, `Tap` or `Pressable` straight inside a
 *    `<Card>` — runs into the card's edges unless its style pads it (1.1.3: the friend page's history).
 *    So every such direct child must carry `padding`, `paddingHorizontal` or `paddingLeft`, inline or in
 *    the named style, or the `Card` itself must be given a horizontal padding.
 * 2. **Glass is never under a fading entrance.** A `Glass` view inside an `Animated.View` with an
 *    `entering` animation starts at opacity 0 and is drawn with no material at all (1.1.3: the undo
 *    toast came up as bare text). Things that appear take a solid background.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..", "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

/** JSX tags in order: opening (with its attributes), closing, or self-closing. Expressions are skipped as text. */
interface Tag { name: string; kind: "open" | "close" | "self"; attrs: string; at: number }
function tags(src: string): Tag[] {
  const out: Tag[] = [];
  const re = /<(\/?)([A-Z][\w.]*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[1]) { out.push({ name: m[2]!, kind: "close", attrs: "", at: m.index }); continue; }
    // The attributes run to the first ">" not inside braces.
    let depth = 0, i = re.lastIndex;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const attrs = src.slice(re.lastIndex, i);
    out.push({ name: m[2]!, kind: attrs.trimEnd().endsWith("/") ? "self" : "open", attrs, at: m.index });
    re.lastIndex = i;
  }
  return out;
}

/** The direct children of each element named `parent`, with the parent's own attributes. */
function childrenOf(all: Tag[], parent: string): { attrs: string; kids: Tag[] }[] {
  const out: { attrs: string; kids: Tag[] }[] = [];
  for (let i = 0; i < all.length; i++) {
    const t = all[i]!;
    if (t.name !== parent || t.kind !== "open") continue;
    const kids: Tag[] = [];
    let depth = 0;
    for (let j = i + 1; j < all.length; j++) {
      const k = all[j]!;
      if (k.kind === "close") { if (depth === 0) break; depth--; continue; }
      if (depth === 0) kids.push(k);
      if (k.kind === "open") depth++;
    }
    out.push({ attrs: t.attrs, kids });
  }
  return out;
}

const PADS = /\bpadding(Horizontal|Left|Start)?\s*:/;
const HAND_BUILT = new Set(["View", "Tap", "Pressable", "Animated.View"]);

/** Does this style attribute pad horizontally: inline, or through a `styles.x` defined with padding in the file? */
function padded(attrs: string, src: string): boolean {
  const style = attrs.match(/style=\{([\s\S]*)\}/)?.[1] ?? "";
  if (PADS.test(style)) return true;
  for (const [, name] of style.matchAll(/styles\.(\w+)/g)) {
    const def = src.match(new RegExp(`\\b${name}:\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    if (PADS.test(def)) return true;
  }
  return false;
}

/**
 * The first hand-built element at `i` that would touch the card's edges, or null. A wrapper that only
 * groups padded rows (a `View` around two `Row`s, a divider around a padded step) is fine: what is
 * checked is whatever actually draws content at the edge.
 */
function unpadded(all: Tag[], i: number, src: string): Tag | null {
  const t = all[i]!;
  if (!HAND_BUILT.has(t.name) || padded(t.attrs, src)) return null;
  if (t.kind === "self") return null;
  let depth = 0, kids = 0;
  for (let j = i + 1; j < all.length; j++) {
    const k = all[j]!;
    if (k.kind === "close") { if (depth === 0) break; depth--; continue; }
    if (depth === 0) {
      kids++;
      // Words or a picture straight inside an unpadded row sit at the edge.
      if (!HAND_BUILT.has(k.name) && /^(Text|ButtonText|Money|SymbolView|Image|PersonAvatar|CategoryIcon)$/.test(k.name)) return t;
      const inner = unpadded(all, j, src);
      if (inner) return inner;
    }
    if (k.kind === "open") depth++;
  }
  return kids ? null : t;
}

describe("layout", () => {
  test("a hand-built row inside a Card pads itself", () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const src = readFileSync(f, "utf8");
      if (!src.includes("<Card")) continue;
      const all = tags(src);
      for (const card of childrenOf(all, "Card")) {
        if (padded(card.attrs, src)) continue;
        for (const k of card.kids) {
          const at = unpadded(all, all.indexOf(k), src);
          if (at) bad.push(`${relative(SRC, f)}:${src.slice(0, at.at).split("\n").length} <${at.name}> touches the card's edges — pad it (S.lg) or use Row`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("Glass is never inside a fading entrance", () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const src = readFileSync(f, "utf8");
      if (!src.includes("<Glass")) continue;
      const all = tags(src);
      all.forEach((t, i) => {
        if (t.name !== "Animated.View" || t.kind !== "open" || !/\bentering=/.test(t.attrs)) return;
        let depth = 0;
        for (let j = i + 1; j < all.length; j++) {
          const k = all[j]!;
          if (k.kind === "close") { if (depth === 0) break; depth--; continue; }
          if (k.name === "Glass") bad.push(`${relative(SRC, f)}:${src.slice(0, k.at).split("\n").length} Glass under an entering animation draws no material — use a solid background`);
          if (k.kind === "open") depth++;
        }
      });
    }
    expect(bad).toEqual([]);
  });
});
