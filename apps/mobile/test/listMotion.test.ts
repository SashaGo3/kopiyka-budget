/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { filterShape, listKey, slideDirection } from "../src/lib/listMotion";

const SRC = join(import.meta.dir, "..", "src");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

describe("position keeping", () => {
  test("is never switched on or off while scrolling, which jumped the list a whole day at once", () => {
    const list = read("components/TransactionList.tsx");
    expect(list).not.toContain("maintainVisibleContentPosition");
    expect(list).toContain('from "@legendapp/list/section-list"');
  });
});

describe("a month switch", () => {
  test("is a new list, so no offset or refresh state carries over from the last month", () => {
    expect(listKey(0, "2026-11-01")).not.toBe(listKey(0, "2026-10-01"));
    expect(listKey(1, "2026-11-01")).not.toBe(listKey(0, "2026-11-01"));
    expect(listKey(0, null)).toBe(listKey(0, null));
    expect(read("app/(tabs)/transactions/index.tsx")).toContain("resetKey={listKey(sortGen, listPeriod?.start ?? null, filterShape(filter, sort))}");
  });
  test("slides a later month in from the right and an earlier one from the left", () => {
    expect(slideDirection("2026-10-01", "2026-11-01")).toBe(1);
    expect(slideDirection("2026-11-15", "2026-10-15")).toBe(-1);
    expect(slideDirection("2025-12-01", "2026-01-01")).toBe(1);
    expect(slideDirection("2026-11-01", "2026-11-01")).toBe(0);
  });
});

describe("tab titles", () => {
  test.each([
    ["transactions/index.tsx", "headerLargeTitle: !custom"],
    ["budgets/index.tsx", "headerLargeTitle: true"],
    ["insights/index.tsx", "headerLargeTitle: true"],
    ["settings/index.tsx", "headerLargeTitle: true"],
  ])("%s keeps the large title", (file, expected) => {
    expect(read(`app/(tabs)/${file}`)).toContain(expected);
  });
});

describe("the empty list's button", () => {
  test("is chosen by emptyListAction, never a fixed Show everything", () => {
    const screen = read("app/(tabs)/transactions/index.tsx");
    expect(screen).toContain("emptyListAction(");
    expect(screen).not.toContain(`action={{ label: t("transactions.empty.action"), onPress: showEverything }}`);
  });
});

describe("a filter change", () => {
  const base = { q: "", categories: [], tags: [], accounts: ["a"], type: null, from: null, to: null } as unknown as Parameters<typeof filterShape>[0];
  test("is a new list that fades in, so the old rows never morph into the new ones", () => {
    expect(listKey(0, "2026-11-01", filterShape({ ...base, tags: ["t"] }, "date"))).not.toBe(listKey(0, "2026-11-01", filterShape(base, "date")));
    expect(filterShape(base, "amount")).not.toBe(filterShape(base, "date"));
    expect(filterShape({ ...base, accounts: ["b"] }, "date")).not.toBe(filterShape(base, "date"));
  });
  test("but typing a search is not: the list stays and only its rows change", () => {
    expect(filterShape({ ...base, q: "lid" }, "date")).toBe(filterShape(base, "date"));
  });
});

test("a new month or filter keeps the one list mounted, so the large title stays attached to its scroll view", () => {
  const list = read("components/TransactionList.tsx");
  expect(list).not.toMatch(/<SectionList\s+key=/);
  expect(list).toMatch(/<Animated\.View key=\{resetKey\}/);
});
