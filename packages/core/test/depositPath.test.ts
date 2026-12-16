import { describe, expect, test } from "bun:test";
import { afterTax, depositMonthsLeft, depositPath, depositStats } from "../src/deposits";

describe("a deposit's path", () => {
  test("simple interest adds the same each month and is never paid on itself", () => {
    const p = depositPath({ balance_minor: 1_000_000, rate_pct: 6, months: 12, monthly_minor: 0, compound: false });
    expect(p.values).toHaveLength(13);
    expect(p.values[1]).toBe(1_005_000);
    expect(p.values[12]).toBe(1_060_000);
    expect(p.interest_minor).toBe(60_000);
  });

  test("compounding earns interest on interest, and top-ups count as paid in", () => {
    const c = depositPath({ balance_minor: 1_000_000, rate_pct: 6, months: 12, monthly_minor: 0, compound: true });
    expect(c.values[12]).toBe(1_061_678);
    const t = depositPath({ balance_minor: 0, rate_pct: 0, months: 3, monthly_minor: 10_000, compound: true });
    expect(t.values).toEqual([0, 10_000, 20_000, 30_000]);
    expect(t.paid).toEqual(t.values);
    expect(t.interest_minor).toBe(0);
  });

  test("months to the end of the term, none once it has ended", () => {
    expect(depositMonthsLeft({ rate_pct: 5, ends: "2027-12-15" }, "2026-12-15")).toBe(12);
    expect(depositMonthsLeft({ rate_pct: 5, ends: "2026-12-01" }, "2026-12-15")).toBeNull();
    expect(depositMonthsLeft({ rate_pct: 5, ends: null }, "2026-12-15")).toBeNull();
  });
});

describe("what a deposit earns", () => {
  test("per day and month, the yearly yield, and how long it takes to double", () => {
    const simple = depositStats(1_000_000, 6, false);
    expect([simple.per_day_minor, simple.per_month_minor, simple.yearly_pct]).toEqual([164, 5000, 6]);
    expect(simple.double_years).toBeCloseTo(16.67, 2);
    const monthly = depositStats(1_000_000, 6, true);
    expect(monthly.yearly_pct).toBeCloseTo(6.1678, 4);
    expect(monthly.double_years).toBeCloseTo(11.58, 2);
    expect(depositStats(1_000_000, 0, true).double_years).toBeNull();
  });

  test("tax takes its share of the interest only", () => {
    expect(afterTax(60_000, 19)).toBe(48_600);
    expect(afterTax(60_000, 0)).toBe(60_000);
  });
});
