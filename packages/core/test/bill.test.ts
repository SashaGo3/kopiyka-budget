import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createPerson, createTransaction } from "../src/repo";
import { ALL, ME, billFromReceipt, draftToStore, partsFromLines, shareBill, splitDraft, type BillItem } from "../src/bill";
import { NOT_REPAYMENT, PAID_BY_SOURCE, REPAY_SOURCE, coveredRows, owingCounts, personBalances, purchaseLinks, repayTarget } from "../src/people";

const item = (key: string, amount_minor: number, holder: string): BillItem => ({ key, name: key, amount_minor, holder });

describe("sharing a bill", () => {
  test("lines go to whoever had them; the rest is divided equally, you taking the odd cent", () => {
    const bill = [item("coffee", 1300, ME), item("latte", 2100, "ola"), item("teapot", 4000, ALL)];
    const s = shareBill(29600, bill, [{ person_id: "ola", fixed: null, items: [] }, { person_id: "max", fixed: null, items: [] }])!;
    expect(s.pool).toBe(26200);
    expect(s.me).toBe(1300 + 8734);
    expect(s.friends).toEqual([2100 + 8733, 8733]);
    expect(s.me + s.friends[0]! + s.friends[1]!).toBe(29600);
  });
  test("a typed amount is the whole of that friend's part, and too much is no split", () => {
    const s = shareBill(10000, [], [{ person_id: "a", fixed: 7000, items: [] }])!;
    expect(s).toMatchObject({ me: 3000, friends: [7000] });
    expect(shareBill(10000, [item("x", 20000, ME)], [{ person_id: "a", fixed: null, items: [] }])).toBeNull();
  });
  test("your own typed amount stands, and the friends without one share the rest", () => {
    const two = [{ person_id: "a", fixed: null, items: [] }, { person_id: "b", fixed: null, items: [] }];
    expect(shareBill(10000, [], two, 0, 2000)).toMatchObject({ me: 2000, friends: [4000, 4000] });
    expect(shareBill(10000, [], [{ person_id: "a", fixed: 7000, items: [] }], 0, 3000)).toMatchObject({ me: 3000, friends: [7000] });
    expect(shareBill(10000, [], [{ person_id: "a", fixed: 7000, items: [] }], 0, 1000)).toBeNull();
  });
  test("a receipt's lines are measured against its total, so a foreign one still adds up", () => {
    expect(billFromReceipt([{ name: "A", price: 10 }, { name: "B", price: 30 }], 40, 16000)).toEqual([
      { name: "A", amount_minor: 4000 }, { name: "B", amount_minor: 12000 }]);
  });
  test("a draft survives the round trip, and nonsense reads as none", () => {
    const d = { friends: [{ person_id: "ola", fixed: null, items: [] }], bill: [item("tea", 500, "ola")], payer: "ola" };
    expect(splitDraft(draftToStore(d))).toEqual(d);
    expect(splitDraft("{")).toBeNull();
    expect(splitDraft(JSON.stringify({ ...d, payer: "nobody" }))!.payer).toBeNull();
  });
});

describe("repayments belong to a purchase", () => {
  const setup = () => {
    const db = openBunDb(); migrate(db);
    const acc = createAccount(db, { name: "A", currency: "PLN" });
    const ola = createPerson(db, { name: "Ola" });
    const dinner = createTransaction(db, { account_id: acc.id, date: "2026-11-01T12:00:00Z", amount_minor: -6200 });
    const lunch = createTransaction(db, { account_id: acc.id, date: "2026-11-05T12:00:00Z", amount_minor: -3000 });
    createTransaction(db, { account_id: acc.id, date: "2026-11-01T12:00:00Z", amount_minor: -10200, person_id: ola.id, share_of: dinner.id });
    createTransaction(db, { account_id: acc.id, date: "2026-11-05T12:00:00Z", amount_minor: -5000, person_id: ola.id, share_of: lunch.id });
    return { db, acc, ola, dinner, lunch };
  };
  test("money back pays the oldest open share, and is listed with that purchase", () => {
    const { db, acc, ola, dinner, lunch } = setup();
    expect(repayTarget(db, ola.id, "PLN", 1)).toBe(dinner.id);
    createTransaction(db, { account_id: acc.id, date: "2026-11-06T12:00:00Z", amount_minor: 10200, person_id: ola.id, source: REPAY_SOURCE, share_of: dinner.id });
    expect(repayTarget(db, ola.id, "PLN", 1)).toBe(lunch.id);
    const links = purchaseLinks(db, dinner.id);
    expect(links.map((l) => l.kind)).toEqual(["share", "repaid"]);
    expect(links[0]!.covered_minor).toBe(10200);
    expect(coveredRows(db, ola.id, "PLN").size).toBe(2);
    expect(owingCounts(personBalances(db))).toEqual({ owe_you: 1, you_owe: 0 });
  });
  test("a friend paying your part is owed to them, and the list leaves it and repayments out", () => {
    const { db, acc, ola, lunch } = setup();
    const mine = createTransaction(db, { account_id: acc.id, date: "2026-11-07T12:00:00Z", amount_minor: -6200 });
    createTransaction(db, { account_id: acc.id, date: "2026-11-07T12:00:00Z", amount_minor: 20000, person_id: ola.id, source: PAID_BY_SOURCE, share_of: mine.id });
    expect(personBalances(db, ola.id)[0]!.owed_minor).toBe(15200 - 20000);
    expect(repayTarget(db, ola.id, "PLN", -1)).toBe(mine.id);
    const shown = db.all<{ id: string }>(`SELECT t.id FROM transactions t WHERE t.deleted=0 AND ${NOT_REPAYMENT}`).map((r) => r.id);
    expect(shown).toContain(mine.id);
    expect(shown).toContain(lunch.id);
    expect(shown.length).toBe(5);
  });
});

describe("receipt lines sorted into a split's categories", () => {
  const bill = [
    { key: "a", name: "Bread", amount_minor: 300, holder: "p1" },
    { key: "b", name: "Lamp", amount_minor: 4000, holder: "p2" },
    { key: "c", name: "Milk", amount_minor: 250, holder: "p1" },
    { key: "d", name: "Bag", amount_minor: 50, holder: ALL },
  ];
  test("a part holding lines costs what its lines add up to, and carries them", () => {
    const out = partsFromLines([{ key: "p1", amount_minor: 0 }, { key: "p2", amount_minor: 999 }], bill);
    expect(out.map((p) => p.amount_minor)).toEqual([550, 4000]);
    expect(out[0]!.items).toEqual([{ name: "Bread", amount_minor: 300 }, { name: "Milk", amount_minor: 250 }]);
  });
  test("a part without lines keeps the amount typed for it", () => {
    expect(partsFromLines([{ key: "p3", amount_minor: 700 }], bill)).toEqual([{ key: "p3", amount_minor: 700 }]);
  });
});

test("receipt lines scaled to the total never add up to more than it", () => {
  const lines = billFromReceipt([{ name: "A", price: 100 }, { name: "B", price: 100 }, { name: "C", price: 100 }], 0, 200);
  expect(lines.reduce((a, l) => a + l.amount_minor, 0)).toBe(200);
});
