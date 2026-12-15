import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createCategory, createPerson, createTransaction, getRow, listRows } from "../src/repo";
import { REPAY_SOURCE, coveredRows, letItGo, markSharePaid, personBalances, removeShare } from "../src/people";

function seed() {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "PLN" });
  const food = createCategory(db, { name: "Eating out" });
  const ola = createPerson(db, { name: "Ola" });
  return { db, acc, food, ola };
}

function bill(s: ReturnType<typeof seed>, date: string, share: number) {
  const own = createTransaction(s.db, { account_id: s.acc.id, date, amount_minor: -share, category_id: s.food.id, payee: "Bistro" });
  const theirs = createTransaction(s.db, { account_id: s.acc.id, date, amount_minor: -share, payee: "Bistro", person_id: s.ola.id, share_of: own.id });
  return { own, theirs };
}

describe("marking a friend's share as paid back", () => {
  test("a repayment pointed at a bill covers that bill first, not the oldest", () => {
    const s = seed();
    const old = bill(s, "2026-11-01T20:00:00+01:00", 3000);
    const fresh = bill(s, "2026-12-01T20:00:00+01:00", 4000);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-02T10:00:00+01:00", amount_minor: 4000, person_id: s.ola.id, payee: "Ola", source: REPAY_SOURCE, share_of: fresh.own.id });
    const covered = coveredRows(s.db, s.ola.id, "PLN");
    expect(covered.get(fresh.theirs.id)).toBe(4000);
    expect(covered.get(old.theirs.id) ?? 0).toBe(0);
  });

  test("what is left over after its bill goes to the oldest", () => {
    const s = seed();
    const old = bill(s, "2026-11-01T20:00:00+01:00", 3000);
    const fresh = bill(s, "2026-12-01T20:00:00+01:00", 4000);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-02T10:00:00+01:00", amount_minor: 5000, person_id: s.ola.id, payee: "Ola", source: REPAY_SOURCE, share_of: fresh.own.id });
    const covered = coveredRows(s.db, s.ola.id, "PLN");
    expect(covered.get(fresh.theirs.id)).toBe(4000);
    expect(covered.get(old.theirs.id)).toBe(1000);
  });

  test("markSharePaid writes the open part on the bill's account, and twice is still once", () => {
    const s = seed();
    bill(s, "2026-11-01T20:00:00+01:00", 3000);
    const fresh = bill(s, "2026-12-01T20:00:00+01:00", 4000);
    const id = markSharePaid(s.db, fresh.theirs.id, "2026-12-03");
    const row = getRow(s.db, "transactions", id!)!;
    expect(row).toMatchObject({ account_id: s.acc.id, amount_minor: 4000, person_id: s.ola.id, source: REPAY_SOURCE, share_of: fresh.own.id });
    expect(markSharePaid(s.db, fresh.theirs.id, "2026-12-03")).toBeNull();
    expect(personBalances(s.db, s.ola.id)).toEqual([{ person_id: s.ola.id, currency: "PLN", owed_minor: 3000 }]);
  });

  test("letting the rest go takes the share still open, not the one just paid", () => {
    const s = seed();
    const old = bill(s, "2026-11-01T20:00:00+01:00", 3000);
    const fresh = bill(s, "2026-12-01T20:00:00+01:00", 4000);
    markSharePaid(s.db, fresh.theirs.id, "2026-12-03");
    expect(letItGo(s.db, s.ola.id, "PLN", { day: "2026-12-04" })).toBe(3000);
    expect(getRow(s.db, "transactions", old.theirs.id)!.person_id).toBeNull();
    expect(getRow(s.db, "transactions", fresh.theirs.id)!.person_id).toBe(s.ola.id);
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
  });

  test("deleting the paid share frees the repayment pointed at it", () => {
    const s = seed();
    const old = bill(s, "2026-11-01T20:00:00+01:00", 3000);
    const fresh = bill(s, "2026-12-01T20:00:00+01:00", 4000);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-05T10:00:00+01:00", amount_minor: 1000, person_id: s.ola.id, payee: "Ola", source: REPAY_SOURCE, share_of: old.own.id });
    const paid = markSharePaid(s.db, fresh.theirs.id, "2026-12-03")!;
    removeShare(s.db, fresh.theirs.id);
    expect(getRow(s.db, "transactions", paid)!.person_id).toBeNull();
    const repayments = listRows(s.db, "transactions", "deleted=0 AND person_id IS NOT NULL AND amount_minor > 0");
    expect(repayments.map((r) => r.amount_minor)).toEqual([1000]);
  });
});
