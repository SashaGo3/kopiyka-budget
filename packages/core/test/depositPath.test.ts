import { describe, expect, test } from "bun:test";
import { depositMonthsLeft, depositPath } from "../src/deposits";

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
