/// <reference types="bun" />
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "..", "src");
const SHORT_SHEETS = new Set(["recurring/confirm", "pick/date", "pick/time", "pick/month", "pick/split-amount"]);

function screenFile(name: string): string | null {
  for (const p of [`app/${name}.tsx`, `app/${name}/index.tsx`]) if (existsSync(join(SRC, p))) return join(SRC, p);
  return null;
}

test("a sheet sized to its content can scroll when the content outgrows the screen", () => {
  const layout = readFileSync(join(SRC, "app/_layout.tsx"), "utf8");
  const fit = [...layout.matchAll(/<Stack\.Screen name="([^"]+)" options=\{fit\}/g)].map((m) => m[1]!);
  expect(fit.length).toBeGreaterThan(5);
  const stuck = fit.filter((name) => {
    if (SHORT_SHEETS.has(name)) return false;
    const file = screenFile(name);
    return !file || !/SheetFrame|ScrollView|FlatList|PickerList|PickerSections/.test(readFileSync(file, "utf8"));
  });
  expect(stuck).toEqual([]);
  const ui = readFileSync(join(SRC, "components/ui.tsx"), "utf8");
  const frame = ui.slice(ui.indexOf("export function SheetFrame"), ui.indexOf("\nexport function", ui.indexOf("export function SheetFrame") + 1));
  expect(frame).toContain("<ScrollView");
  expect(frame).toContain("maxHeight");
});

test("a sheet's ScrollView is never the first view down its tree: react-native-screens resizes that one to the whole sheet and the content vanishes", () => {
  const ui = readFileSync(join(SRC, "components/ui.tsx"), "utf8");
  const frame = ui.slice(ui.indexOf("export function SheetFrame"), ui.indexOf("\nexport function", ui.indexOf("export function SheetFrame") + 1));
  const body = frame.slice(frame.indexOf("return ("));
  expect(body.indexOf("collapsable={false}")).toBeGreaterThan(-1);
  expect(body.indexOf("collapsable={false}")).toBeLessThan(body.indexOf("<ScrollView"));
});

test("the read-only entry keeps its total in place and scrolls only the receipt's lines", () => {
  const receipt = readFileSync(join(SRC, "app/receipt/[id].tsx"), "utf8");
  expect(receipt).toContain("scroll={false}");
  expect(receipt).toMatch(/function Lines[\s\S]*<ScrollView/);
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

test("nothing animates its position in a list: a neighbour changing height leaves it overlapping", () => {
  const moving = files(SRC).filter((f) => /\blayout=\{/.test(readFileSync(f, "utf8"))).map((f) => f.slice(SRC.length + 1));
  expect(moving).toEqual([]);
});
