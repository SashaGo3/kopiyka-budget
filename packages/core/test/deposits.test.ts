import { describe, expect, test } from "bun:test";
import { depositInterest, depositOf, depositToStore, plannedDepositNotifications } from "../src/deposits";
import type { Account } from "../src/models";

describe("deposits", () => {
  const acc = (deposit: string | null, extra: Partial<Account> = {}) => ({ id: "d", deleted: 0, archived: 0, deposit, ...extra }) as Account;
  test("terms are read safely", () => {
    expect(depositOf(acc(depositToStore({ rate_pct: 5.5, ends: "2027-03-12" })))).toEqual({ rate_pct: 5.5, ends: "2027-03-12" });
    expect(depositOf(acc('{"rate_pct": -1}'))).toBeNull();
    expect(depositOf(acc('{"rate_pct": 4, "ends": "soon"}'))).toEqual({ rate_pct: 4, ends: null });
  });
  test("a week before the end, and on the day", () => {
    const a = acc(depositToStore({ rate_pct: 5, ends: "2026-12-20" }));
    expect(plannedDepositNotifications([a], "2026-11-29")).toEqual([
      { account_id: "d", fire_day: "2026-12-13", kind: "soon" }, { account_id: "d", fire_day: "2026-12-20", kind: "ends" }]);
    expect(plannedDepositNotifications([{ ...a, archived: 1 }], "2026-11-29")).toEqual([]);
  });
  test("simple interest to the end of the term", () => {
    // 10 000.00 at 5 % for 73 days: 100.00.
    expect(depositInterest(1_000_000, { rate_pct: 5, ends: "2027-02-10" }, "2026-11-29")).toBe(10_000);
  });
});
