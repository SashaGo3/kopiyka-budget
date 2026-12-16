import { expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createCategory, createTransaction, getRow, shareItems } from "../src";
import { receiptParts, splitByReceipt, splitGroup, wholeEntry } from "../src/scanSplit";

function setup() {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "EUR" });
  const food = createCategory(db, { name: "Food", kind: "expense" });
  const home = createCategory(db, { name: "Home", kind: "expense" });
  const tx = createTransaction(db, { account_id: acc.id, date: "2026-12-04T10:00:00", amount_minor: -3000, payee: "Lidl", notes: "weekly", category_id: food.id });
  return { db, acc, food, home, tx };
}

test("a scanned receipt splits a saved entry, keeping its id, and each part keeps its own lines", () => {
  const { db, food, home, tx } = setup();
  const ids = splitByReceipt(db, tx.id, {
    category_id: food.id, basis: 3000, currency: "EUR", lines: [{ name: "Bread", price: 2 }, { name: "Milk", price: 8 }],
    parts: [{ category_id: home.id, amount_minor: 2000, lines: [{ name: "Lamp", price: 20 }] }],
  }, "r.jpg");
  expect(ids[0]).toBe(tx.id);
  expect(ids).toHaveLength(2);
  const [a, b] = ids.map((id) => getRow(db, "transactions", id)!);
  expect([a!.amount_minor, b!.amount_minor]).toEqual([-1000, -2000]);
  expect(b!.category_id).toBe(home.id);
  expect([a!.payee, b!.payee, b!.notes, b!.photo]).toEqual(["Lidl", "Lidl", "weekly", "r.jpg"]);
  expect(shareItems(a!.items).map((i) => i.name)).toEqual(["Bread", "Milk"]);
  expect(shareItems(b!.items)).toEqual([{ name: "Lamp", amount_minor: 2000 }]);
  expect(receiptParts(db, b!.id)).toEqual(ids);
});

test("one category only adds the lines and changes nothing else", () => {
  const { db, food, tx } = setup();
  splitByReceipt(db, tx.id, { category_id: food.id, currency: "EUR", lines: [{ name: "Bread", price: 30 }], parts: [] }, null);
  const row = getRow(db, "transactions", tx.id)!;
  expect([row.amount_minor, row.category_id, row.photo, row.notes]).toEqual([-3000, food.id, null, "weekly"]);
  expect(shareItems(row.items)).toHaveLength(1);
  expect(receiptParts(db, tx.id)).toEqual([tx.id]);
});

test("a split's parts are one group from any of them, and read as one entry", () => {
  const { db, acc, home, tx } = setup();
  const part = createTransaction(db, { account_id: acc.id, date: tx.date, amount_minor: -500, category_id: home.id, split_of: tx.id });
  expect(splitGroup(db, part.id).map((r) => r.id)).toEqual([tx.id, part.id]);
  expect(receiptParts(db, tx.id)).toEqual([tx.id, part.id]);
  expect(wholeEntry(splitGroup(db, part.id))!.amount_minor).toBe(-3500);
  expect(wholeEntry(splitGroup(db, part.id))!.id).toBe(tx.id);
});
