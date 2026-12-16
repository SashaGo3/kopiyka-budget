import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { categorySpend, createAccount, createCategory, createPerson, createDebt, createTransaction, getRow, listRows, remove } from "../src/repo";
import { budgetPeople, byAmount, inOrder, divideShares, itemsToStore, letItGo, listPeople, personBalances, personBetween, personHistory, removePerson, shareItems, sharesOf, toSplitQueue } from "../src/people";
import { exportBackup, importBackup } from "../src/backup";
import { payeeHistory } from "../src/payee";

function seed() {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "PLN" });
  const food = createCategory(db, { name: "Eating out" });
  const ola = createPerson(db, { name: " Ola " });
  const max = createPerson(db, { name: "Max" });
  return { db, acc, food, ola, max };
}

function dinner(s: ReturnType<typeof seed>, date = "2026-11-07T20:00:00+01:00", total = 12000) {
  const [mine, a, b] = divideShares(total, [1, 1, 1]);
  const own = createTransaction(s.db, { account_id: s.acc.id, date, amount_minor: -mine!, category_id: s.food.id, payee: "Bistro", tag_ids: "[]" });
  const olaShare = createTransaction(s.db, { account_id: s.acc.id, date, amount_minor: -a!, payee: "Bistro", person_id: s.ola.id, share_of: own.id, items: itemsToStore([{ name: "Pierogi", amount_minor: a! }]) });
  const maxShare = createTransaction(s.db, { account_id: s.acc.id, date, amount_minor: -b!, payee: "Bistro", person_id: s.max.id, share_of: own.id });
  return { own, olaShare, maxShare };
}

describe("divideShares", () => {
  test("adds up exactly, the first share taking the rounding", () => {
    expect(divideShares(10000, [1, 1, 1])).toEqual([3334, 3333, 3333]);
    expect(divideShares(10000, [1, 2])).toEqual([3334, 6666]);
    expect(divideShares(-999, [1, 1])).toEqual([500, 499]);
  });
  test("weights that are not positive get nothing, and the rounding goes to the first that counts", () => {
    expect(divideShares(1000, [0, 1, 1])).toEqual([0, 500, 500]);
    expect(divideShares(1001, [0, 1, 1])).toEqual([0, 501, 500]);
    expect(divideShares(1000, [])).toEqual([]);
    expect(divideShares(1000, [0, 0])).toEqual([0, 0]);
  });
});

describe("people", () => {
  test("a name is trimmed and the list keeps the order friends were added in", () => {
    const { db, ola, max } = seed();
    expect(ola.name).toBe("Ola");
    expect(listPeople(db).map((p) => p.id)).toEqual([ola.id, max.id]);
  });

  test("a friend's share is not your spending: the month counts only your part", () => {
    const s = seed();
    dinner(s);
    const spent = categorySpend(s.db, "2026-11-01", "2026-12-01");
    expect(spent).toEqual([{ category_id: s.food.id, currency: "PLN", spent_minor: -4000 }]);
  });

  test("what a friend owes is their shares less what they paid back, per currency", () => {
    const s = seed();
    dinner(s);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-09T10:00:00+01:00", amount_minor: 2500, person_id: s.ola.id, payee: "Ola" });
    expect(personBalances(s.db)).toEqual(expect.arrayContaining([
      { person_id: s.ola.id, currency: "PLN", owed_minor: 1500 },
      { person_id: s.max.id, currency: "PLN", owed_minor: 4000 },
    ]));
    expect(categorySpend(s.db, "2026-11-01", "2026-12-01").every((r) => r.spent_minor === -4000)).toBe(true);
  });

  test("history runs oldest first with the balance after each line, and names the purchase", () => {
    const s = seed();
    const { own } = dinner(s);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-09T10:00:00+01:00", amount_minor: 4000, person_id: s.ola.id });
    const lines = personHistory(s.db, s.ola.id);
    expect(lines.map((l) => [l.kind, l.balance_minor])).toEqual([["share", 4000], ["repaid", 0]]);
    expect(lines[0]!.purchase?.id).toBe(own.id);
    expect(lines[0]!.items).toEqual([{ name: "Pierogi", amount_minor: 4000 }]);
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
  });

  test("sharesOf finds what was carved from a purchase", () => {
    const s = seed();
    const { own, olaShare, maxShare } = dinner(s);
    expect(sharesOf(s.db, own.id).map((t) => t.id).sort()).toEqual([olaShare.id, maxShare.id].sort());
  });

  test("a share never teaches a shop's category", () => {
    const s = seed();
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-07T20:00:00+01:00", amount_minor: -4000, payee: "Cafe Nero", person_id: s.ola.id });
    expect(payeeHistory(s.db, "Cafe Nero")?.category_id ?? null).toBeNull();
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-01T09:00:00+01:00", amount_minor: -1500, payee: "Cafe Nero", category_id: s.food.id });
    expect(payeeHistory(s.db, "Cafe Nero")?.category_id).toBe(s.food.id);
  });
});

describe("letItGo", () => {
  test("what is still owed becomes yours under the purchase's category, the same rows", () => {
    const s = seed();
    const { olaShare } = dinner(s);
    expect(letItGo(s.db, s.ola.id, "PLN")).toBe(4000);
    const row = getRow(s.db, "transactions", olaShare.id)!;
    expect([row.person_id, row.category_id, row.items]).toEqual([null, s.food.id, null]);
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
    expect(categorySpend(s.db, "2026-11-01", "2026-12-01")[0]!.spent_minor).toBe(-8000);
  });

  test("a share partly paid is split: the paid part stays theirs, the rest becomes yours", () => {
    const s = seed();
    const { olaShare } = dinner(s);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-09T10:00:00+01:00", amount_minor: 1500, person_id: s.ola.id });
    expect(letItGo(s.db, s.ola.id, "PLN", { categoryId: null })).toBe(2500);
    expect(getRow(s.db, "transactions", olaShare.id)!.amount_minor).toBe(-1500);
    const yours = listRows(s.db, "transactions", "deleted=0 AND person_id IS NULL AND share_of=? AND amount_minor=-2500", [olaShare.share_of!]);
    expect(yours.length).toBe(1);
    expect(personBalances(s.db, s.ola.id)).toEqual([]);
    const total = s.db.get<{ s: number }>(`SELECT SUM(amount_minor) AS s FROM transactions WHERE deleted=0 AND amount_minor<0`)!.s;
    expect(total).toBe(-12000);
  });

  test("the newest shares are the unpaid ones", () => {
    const s = seed();
    const first = dinner(s, "2026-11-01T20:00:00+01:00", 3000);
    const second = dinner(s, "2026-11-05T20:00:00+01:00", 6000);
    createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-06T10:00:00+01:00", amount_minor: 1000, person_id: s.ola.id });
    expect(letItGo(s.db, s.ola.id, "PLN")).toBe(2000);
    expect(getRow(s.db, "transactions", first.olaShare.id)!.person_id).toBe(s.ola.id);
    expect(getRow(s.db, "transactions", second.olaShare.id)!.person_id).toBeNull();
  });

  test("nothing happens when nothing is owed", () => {
    const s = seed();
    expect(letItGo(s.db, s.ola.id, "PLN")).toBe(0);
  });
});

describe("small readers", () => {
  test("items read safely and store as NULL when empty", () => {
    expect(shareItems('[{"name":" Lamp ","amount_minor":4000},{"name":"","amount_minor":1},{"name":"x","amount_minor":-5}]')).toEqual([{ name: "Lamp", amount_minor: 4000 }]);
    expect(shareItems("nope")).toEqual([]);
    expect(itemsToStore([])).toBeNull();
    expect(budgetPeople('["a","a",3,"b"]')).toEqual(["a", "b"]);
    expect(budgetPeople(null)).toEqual([]);
  });

  test("the To split queue holds marked payments until they are split", () => {
    const s = seed();
    const t = createTransaction(s.db, { account_id: s.acc.id, date: "2026-11-07T20:00:00+01:00", amount_minor: -9000, to_split: 1 });
    expect(toSplitQueue(s.db).map((r) => r.id)).toEqual([t.id]);
  });
});

describe("backups", () => {
  test("people travel with a backup", () => {
    const a = seed();
    dinner(a);
    const file = exportBackup(a.db);
    const b = openBunDb(); migrate(b);
    importBackup(b, file);
    expect(listPeople(b).map((p) => p.name)).toEqual(["Ola", "Max"]);
    expect(personBalances(b).length).toBe(2);
  });

  test("replacing from a file from before people leaves the phone's friends alone", () => {
    const a = seed();
    const file = exportBackup(a.db) as unknown as Record<string, unknown>;
    delete file.people;
    importBackup(a.db, file as never, { mode: "replace" });
    expect(listPeople(a.db).length).toBe(2);
  });
});

describe("a person's debts between friends, and removing a person", () => {
  test("a debt between two friends is on both friends' lists", () => {
    const s = seed();
    const d = createDebt(s.db, { person: "Ola", person_id: s.ola.id, other_id: s.max.id, direction: "owed_to_me", amount_minor: 500, currency: "PLN", opened_date: "2026-12-01" });
    expect(personBetween(s.db, s.ola.id).map((x) => x.id)).toEqual([d.id]);
    expect(personBetween(s.db, s.max.id).map((x) => x.id)).toEqual([d.id]);
  });
  test("a person nothing names can be removed; one a row or a debt names cannot", () => {
    const s = seed();
    expect(removePerson(s.db, s.max.id)).toBe(true);
    expect(getRow(s.db, "people", s.max.id)?.deleted).toBe(1);
    const sam = createPerson(s.db, { name: "Sam" });
    const d = createDebt(s.db, { person: "Ola", person_id: s.ola.id, other_id: sam.id, direction: "owed_to_me", amount_minor: 500, currency: "PLN", opened_date: "2026-12-01" });
    expect(removePerson(s.db, sam.id)).toBe(false);
    expect(getRow(s.db, "people", sam.id)?.deleted).toBe(0);
    remove(s.db, "debts", d.id);
    expect(removePerson(s.db, sam.id)).toBe(true);
    const own = createTransaction(s.db, { account_id: s.acc.id, date: "2026-12-01T10:00:00", amount_minor: -100, person_id: s.ola.id });
    expect(own.id).toBeTruthy();
    expect(removePerson(s.db, s.ola.id)).toBe(false);
  });
});

describe("lines keep the receipt's order, and sort by amount on request", () => {
  test("stored lines read in the order they were written; by amount is biggest first, ties in their own order", () => {
    const json = JSON.stringify([{ name: "Bread", amount_minor: 641 }, { name: "Lamp", amount_minor: 4585 }, { name: "Milk", amount_minor: 320 }, { name: "Bulb", amount_minor: 641 }]);
    expect(shareItems(json).map((x) => x.name)).toEqual(["Bread", "Lamp", "Milk", "Bulb"]);
    expect(inOrder(shareItems(json), "amount", (x) => x.amount_minor).map((x) => x.name)).toEqual(["Lamp", "Bread", "Bulb", "Milk"]);
    expect(inOrder(shareItems(json), "receipt", (x) => x.amount_minor).map((x) => x.name)).toEqual(["Bread", "Lamp", "Milk", "Bulb"]);
  });
  test("byAmount sorts anything by the amount it is given, without touching the input", () => {
    const list = [1, 3, 2];
    expect(byAmount(list, (x) => x)).toEqual([3, 2, 1]);
    expect(list).toEqual([1, 3, 2]);
  });
});
