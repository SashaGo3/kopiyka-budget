import { describe, expect, test } from "bun:test";
import { blockOf, computeBlock, streakOf, suggestBlocks, weekday, type BlockRow } from "../src/blocks";

const cats = [{ id: "food", parent_id: null }, { id: "cafe", parent_id: "food" }, { id: "rent", parent_id: null }];
const row = (day: string, amount: number, o: Partial<BlockRow> = {}): BlockRow => ({ day, amount_minor: amount, category_id: "cafe", tag_ids: [], account_id: "a", currency: "PLN", payee: null, ...o });
const ctx = { today: "2026-11-20", startDay: 1, cats };

describe("computeBlock", () => {
  test("a folder counts what is inside it; this month is compared day for day with the usual", () => {
    const rows = [row("2026-11-05", -1000), row("2026-10-05", -500), row("2026-10-25", -9999), row("2026-09-10", -700), row("2026-11-06", -300, { category_id: "rent" })];
    const r = computeBlock(rows, { measure: "spent", scope: { categories: ["food"] }, time: "period", view: "number" }, ctx);
    expect(r.value).toBe(1000);
    // Oct 1–20 and Sep 1–20 and Aug 1–20: 500 + 700 + 0, the 25 October purchase is past the 20th.
    expect(r.usual).toBe(400);
  });

  test("a limit warns when over, and when the pace is heading over", () => {
    const rows = [row("2026-11-02", -6000), row("2026-10-02", -100)];
    const spec = { measure: "spent" as const, scope: {}, time: "period" as const, view: "number" as const };
    expect(computeBlock(rows, { ...spec, limit: 5000 }, ctx).over).toBe(true);
    const r = computeBlock(rows, { ...spec, limit: 7000 }, ctx);
    expect(r.over).toBe(false);
    expect(r.heading).toBe(true);   // 6 000 in 20 days of 30 is heading for 9 000
  });

  test("income, transfers' absence and one currency", () => {
    const rows = [row("2026-11-03", 50000), row("2026-11-04", -100), row("2026-11-04", 900, { currency: "EUR" })];
    const r = computeBlock(rows, { measure: "earned", scope: {}, time: "period", view: "number" }, ctx);
    expect(r.currency).toBe("PLN");
    expect(r.value).toBe(50000);
  });

  test("weekdays add up a span by day of the week", () => {
    expect(weekday("2026-11-16")).toBe(0);   // a Monday
    const r = computeBlock([row("2026-11-16", -100), row("2026-11-09", -200)], { measure: "count", scope: {}, time: "weekdays", view: "bars" }, ctx);
    expect(r.bars[0]!.value).toBe(2);
  });
});

test("a streak is the days since the last one, and the longest gap in the year", () => {
  expect(streakOf([row("2026-11-01", -1), row("2026-11-10", -1)], "2026-11-15")).toEqual({ days: 5, best: 8 });
  expect(streakOf([], "2026-11-15")).toBeNull();
});

test("the dice find a tag climbing above its usual", () => {
  const rows: BlockRow[] = [];
  for (const m of ["06", "07", "08", "09"]) rows.push(row(`2026-${m}-05`, -2000, { tag_ids: ["mc"] }));
  for (const m of ["10", "11"]) rows.push(row(`2026-${m}-05`, -9000, { tag_ids: ["mc"] }));
  const hints = suggestBlocks(rows, { ...ctx, tagIds: ["mc"] });
  expect(hints[0]).toMatchObject({ kind: "rising", about: "mc", spec: { scope: { tags: ["mc"] }, view: "bars" } });
});

test("stored params that make no sense fall back instead of breaking the card", () => {
  expect(blockOf({ measure: "nonsense", scope: { tags: ["x", 3] }, limit: -5 })).toEqual({ measure: "spent", time: "months", view: "bars", scope: { categories: undefined, tags: ["x"], accounts: undefined, under_minor: undefined }, limit: undefined, currency: undefined });
});
