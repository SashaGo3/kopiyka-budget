import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createPerson, createTransaction } from "../src/repo";
import { recordOwe, SELF } from "../src/debts";
import { REPAY_SOURCE, itemsToStore } from "../src/people";
import { FRIENDS_OF_ROW, NOT_FOLDED_SHARE, billMinor, billShareText, entryRoot, purchaseBill, statement, statementText, type ShareWords } from "../src/statement";

function seed() {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "PLN" });
  const ola = createPerson(db, { name: "Ola" });
  const max = createPerson(db, { name: "Max" });
  const kasia = createPerson(db, { name: "Kasia" });
  const names = new Map([[ola.id, "Ola"], [max.id, "Max"], [kasia.id, "Kasia"]]);
  const restaurant = createTransaction(db, { account_id: acc.id, date: "2026-12-14T20:00:00Z", amount_minor: -4000, payee: "Lwów", items: itemsToStore([{ name: "Soup", amount_minor: 1500 }]) });
  const olaShare = createTransaction(db, { account_id: acc.id, date: restaurant.date, amount_minor: -5000, payee: "Lwów", person_id: ola.id, share_of: restaurant.id, items: itemsToStore([{ name: "Pierogi", amount_minor: 3000 }]) });
  createTransaction(db, { account_id: acc.id, date: restaurant.date, amount_minor: -3000, payee: "Lwów", person_id: max.id, share_of: restaurant.id });
  const bill = "gift-1";
  recordOwe(db, { debtor: SELF, creditor: ola.id, amount_minor: 2000, currency: "PLN", day: "2026-12-15", note: "Gift shop", bill_id: bill, names });
  recordOwe(db, { debtor: max.id, creditor: ola.id, amount_minor: 1000, currency: "PLN", day: "2026-12-15", note: "Gift shop", bill_id: bill, names });
  return { db, acc, ola, max, kasia, restaurant, olaShare, names };
}

const words = (names: Map<string, string>): ShareWords => ({
  name: (who) => (who === SELF ? "You" : names.get(who) ?? "?"),
  money: (m, c) => `${(m / 100).toFixed(2)} ${c}`,
  day: (d) => d,
  paidBy: (n) => `paid by ${n}`,
  total: (a) => `Total ${a}`,
  shared: "Shared",
  settled: "paid",
  pays: (a, b, m) => `${a} pays ${b} ${m}`,
});

describe("purchaseBill", () => {
  test("is the whole bill: your part and every friend's, with what is still open", () => {
    const s = seed();
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-16T10:00:00Z", amount_minor: 2000, payee: "Ola", person_id: s.ola.id, source: REPAY_SOURCE, share_of: s.restaurant.id });
    const b = purchaseBill(s.db, s.restaurant.id)!;
    expect(b.total_minor).toBe(12000);
    expect(b.parts.map((p) => [p.who, p.amount_minor, p.open_minor, p.rest_minor])).toEqual([
      [SELF, 4000, 0, 2500], [s.ola.id, 5000, 3000, 2000], [s.max.id, 3000, 3000, 3000],
    ]);
  });
});

describe("statement", () => {
  test("groups every open bill with the chosen people and nets it in the fewest payments", () => {
    const s = seed();
    const st = statement(s.db, { people: [s.ola.id, s.max.id] });
    expect(st.bills.map((b) => [b.title, b.payer])).toEqual([["Lwów", SELF], ["Gift shop", s.ola.id]]);
    const net = st.net.map((n) => [n.debtor, n.creditor, n.owed_minor]);
    expect(net).toEqual([[s.max.id, SELF, 4000], [s.ola.id, SELF, 2000]]);
  });
  test("a bill left out is not counted", () => {
    const s = seed();
    const st = statement(s.db, { people: [s.ola.id], exclude: [s.restaurant.id] });
    expect(st.included.map((b) => b.title)).toEqual(["Gift shop"]);
    expect(st.net.map((n) => [n.debtor, n.creditor, n.owed_minor])).toEqual([[SELF, s.ola.id, 2000]]);
  });
  test("only the chosen people's parts are shown, and someone not in any bill gets nothing", () => {
    const s = seed();
    const st = statement(s.db, { people: [s.ola.id] });
    expect(st.bills[0]!.parts.map((p) => p.who)).toEqual([SELF, s.ola.id]);
    expect(statement(s.db, { people: [s.kasia.id] }).bills).toEqual([]);
  });
  test("a date range keeps an event's bills", () => {
    const s = seed();
    expect(statement(s.db, { people: [s.ola.id], from: "2026-12-15", to: "2026-12-20" }).bills.map((b) => b.title)).toEqual(["Gift shop"]);
  });
});

describe("share text", () => {
  test("a bill reads as blocks a messenger shows as written", () => {
    const s = seed();
    expect(billShareText(purchaseBill(s.db, s.restaurant.id)!, words(s.names))).toBe([
      "🧾 Lwów · 2026-12-14\nTotal 120.00 PLN · paid by You",
      "👤 You — 40.00 PLN\n   • Soup — 15.00 PLN\n   • Shared — 25.00 PLN",
      "👤 Ola — 50.00 PLN\n   • Pierogi — 30.00 PLN\n   • Shared — 20.00 PLN",
      "👤 Max — 30.00 PLN",
      "➡️ Ola pays You 50.00 PLN\n➡️ Max pays You 30.00 PLN",
    ].join("\n\n"));
  });
  test("a statement lists each bill and the payments that settle it", () => {
    const s = seed();
    const text = statementText("Who owes whom", statement(s.db, { people: [s.ola.id] }), words(s.names));
    expect(text).toBe([
      "💸 Who owes whom",
      "🧾 Lwów · 2026-12-14 — paid by You\n   Ola 50.00 PLN",
      "🧾 Gift shop · 2026-12-15 — paid by Ola\n   You 20.00 PLN",
      "➡️ Ola pays You 30.00 PLN",
    ].join("\n\n"));
  });
});

describe("entryRoot", () => {
  test("a friend's share opens as the purchase it was carved from; anything else as itself", () => {
    const s = seed();
    expect(entryRoot(s.db, s.olaShare.id)).toBe(s.restaurant.id);
    expect(entryRoot(s.db, s.restaurant.id)).toBe(s.restaurant.id);
    expect(entryRoot(s.db, "nope")).toBe("nope");
  });
});

describe("one row in the list", () => {
  test("a purchase carries its friends' shares, and the shares themselves are folded into it", () => {
    const s = seed();
    const rows = s.db.all<{ id: string; amount_minor: number; friends_minor: number; friends_ids: string | null }>(
      `SELECT t.id, t.amount_minor, ${FRIENDS_OF_ROW} FROM transactions t WHERE t.deleted=0 AND ${NOT_FOLDED_SHARE}`);
    expect(rows.map((r) => [r.id, billMinor(r), r.friends_ids])).toEqual([[s.restaurant.id, -12000, `${s.ola.id},${s.max.id}`]]);
  });
  test("a share whose purchase was deleted shows on its own again", () => {
    const s = seed();
    s.db.run("UPDATE transactions SET deleted=1 WHERE id=?", [s.restaurant.id]);
    const rows = s.db.all<{ id: string }>(`SELECT t.id FROM transactions t WHERE t.deleted=0 AND ${NOT_FOLDED_SHARE}`);
    expect(rows).toHaveLength(2);
  });
});

describe("the list's friends sum stays fast", () => {
  test("a purchase's shares are found through an index, not a scan of every row", () => {
    const s = seed();
    const plan = s.db.all<{ detail: string }>(`EXPLAIN QUERY PLAN SELECT t.id, ${FRIENDS_OF_ROW} FROM transactions t`).map((r) => r.detail).join("\n");
    expect(plan).toMatch(/fs USING INDEX idx_tx_share_of/);
  });
});
