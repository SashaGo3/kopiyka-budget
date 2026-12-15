import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createDebt, createPerson, createTransaction, getRow, remove } from "../src/repo";
import { letItGo, personBalances, personHistory, REPAY_SOURCE, removeShare, repayOverflow, undoRemoveShare, repayTarget, shareRepayments } from "../src/people";
import { payDebts } from "../src/debts";

function seed() {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "PLN" });
  const ola = createPerson(db, { name: "Ola" });
  const debt = createDebt(db, { person: "Ola", person_id: ola.id, direction: "owed_to_me", amount_minor: 10000, currency: "PLN", opened_date: "2026-12-01" });
  const pay = (minor: number) => payDebts(db, {
    personId: ola.id, name: "Ola", currency: "PLN", amount_minor: minor, theyPaid: true, accountId: acc.id, date: "2026-12-02T12:00:00Z", day: "2026-12-02",
    repayRest: (rest) => { createTransaction(db, { account_id: acc.id, date: "2026-12-02T12:00:00Z", amount_minor: rest, payee: "Ola", person_id: ola.id, source: REPAY_SOURCE, share_of: repayTarget(db, ola.id, "PLN", 1) }); },
  });
  return { db, acc, ola, debt, pay };
}

describe("a debt recorded too big and paid back short", () => {
  test("letting the rest go leaves nothing owed", () => {
    const s = seed();
    s.pay(9975);
    expect(personBalances(s.db, s.ola.id)).toEqual([{ person_id: s.ola.id, currency: "PLN", owed_minor: 25 }]);
    letItGo(s.db, s.ola.id, "PLN", { day: "2026-12-03" });
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
  });
  test("deleting the debt leaves nothing owed either way", () => {
    const s = seed();
    s.pay(9975);
    remove(s.db, "debts", s.debt.id);
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
    expect(personHistory(s.db, s.ola.id)).toEqual([]);
  });
});

describe("a friend's share recorded too big and paid back short", () => {
  function shared() {
    const s = seed();
    remove(s.db, "debts", s.debt.id);
    const own = createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T20:00:00Z", amount_minor: -5000, payee: "Bistro" });
    const share = createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T20:00:00Z", amount_minor: -10000, payee: "Bistro", person_id: s.ola.id, share_of: own.id });
    s.pay(9975);
    return { ...s, own, share };
  }
  test("letting the rest go leaves nothing owed", () => {
    const s = shared();
    expect(personBalances(s.db, s.ola.id)).toEqual([{ person_id: s.ola.id, currency: "PLN", owed_minor: 25 }]);
    letItGo(s.db, s.ola.id, "PLN", { day: "2026-12-03" });
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
  });
  test("deleting the share does not turn its repayment into money you owe", () => {
    const s = shared();
    removeShare(s.db, s.share.id);
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
  });
});

describe("removeShare", () => {
  function shared(paid: number) {
    const s = seed();
    remove(s.db, "debts", s.debt.id);
    const own = createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T20:00:00Z", amount_minor: -5000, payee: "Bistro" });
    const share = createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T20:00:00Z", amount_minor: -10000, payee: "Bistro", person_id: s.ola.id, share_of: own.id });
    s.pay(paid);
    return { ...s, own, share };
  }
  const repays = (s: ReturnType<typeof shared>) => s.db.all<{ id: string; amount_minor: number; person_id: string | null }>("SELECT id, amount_minor, person_id FROM transactions WHERE deleted=0 AND amount_minor > 0 ORDER BY rowid");
  test("says how much paid back would be left over", () => {
    const s = shared(9975);
    expect(shareRepayments(s.db, s.share.id)).toBe(9975);
    expect(shareRepayments(s.db, s.own.id)).toBe(0);
  });
  test("keeps the money that came in, as plain income, and nothing is owed", () => {
    const s = shared(9975);
    const before = repays(s);
    expect(removeShare(s.db, s.share.id)).not.toBeNull();
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
    expect(repays(s)).toEqual([{ ...before[0]!, person_id: null }]);
  });
  test("or deletes the repayment with it", () => {
    const s = shared(9975);
    removeShare(s.db, s.share.id, "delete");
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
    expect(repays(s)).toEqual([]);
  });
  test("only what paid for the deleted share moves, and the rest keeps its id", () => {
    const s = shared(12000);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T21:00:00Z", amount_minor: -4000, payee: "Bar", person_id: s.ola.id, share_of: s.own.id });
    const id = repays(s)[0]!.id;
    removeShare(s.db, s.share.id);
    expect(personBalances(s.db, s.ola.id)).toEqual([{ person_id: s.ola.id, currency: "PLN", owed_minor: 2000 }]);
    const after = repays(s);
    expect(after.find((r) => r.id === id)).toEqual({ id, amount_minor: 2000, person_id: s.ola.id });
    expect(after.filter((r) => !r.person_id).map((r) => r.amount_minor)).toEqual([10000]);
  });
  test("undo puts the share and its repayments back as they were", () => {
    const s = shared(12000);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T21:00:00Z", amount_minor: -4000, payee: "Bar", person_id: s.ola.id, share_of: s.own.id });
    const before = repays(s);
    const balance = personBalances(s.db, s.ola.id);
    undoRemoveShare(s.db, removeShare(s.db, s.share.id)!);
    expect(repays(s)).toEqual(before);
    expect(personBalances(s.db, s.ola.id)).toEqual(balance);
  });
  test("a repayment row is not a share", () => {
    const s = shared(9975);
    expect(removeShare(s.db, repays(s)[0]!.id)).toBeNull();
  });
});

describe("repayOverflow", () => {
  test("records what is owed and names the rest", () => {
    expect(repayOverflow(9975, 10000)).toEqual({ record: 9975, extra: 25 });
    expect(repayOverflow(9975, 5000)).toEqual({ record: 5000, extra: 0 });
    expect(repayOverflow(0, -300)).toEqual({ record: 0, extra: 300 });
  });
});
