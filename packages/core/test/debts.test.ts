import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { categorySpend, createAccount, createCategory, createDebt, createPerson, createTransaction, getRow, listRows } from "../src/repo";
import { letItGo, personBalances, personHistory } from "../src/people";
import { debtPeopleSql } from "../src/debtPeople";
import { SELF, allocate, debtChoices, debtLeft, debtPaid, debtTotals, isOverdue, listBetween, listDebts, pairBalances, payDebts, plannedDebtNotifications, recordOwe, settleDebt, settleIfPaid, settleUpPlan } from "../src/debts";
import { DEFAULT_DEBT_NOTIFY_TIME } from "../src/models";

function seed() {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "PLN" });
  return { db, acc };
}

describe("debts", () => {
  test("listDebts filters by settled state", () => {
    const { db } = seed();
    const open = createDebt(db, { person: "Alex", amount_minor: 5000, currency: "PLN", opened_date: "2026-09-01" });
    const settled = createDebt(db, { person: "Bo", amount_minor: 2000, currency: "PLN", opened_date: "2026-08-01", settled_date: "2026-08-15" });
    expect(listDebts(db).map((d) => d.id).sort()).toEqual([open.id, settled.id].sort());
    expect(listDebts(db, { settled: false }).map((d) => d.id)).toEqual([open.id]);
    expect(listDebts(db, { settled: true }).map((d) => d.id)).toEqual([settled.id]);
  });

  test("debtTotals sums per currency and direction, open debts only", () => {
    const { db } = seed();
    createDebt(db, { person: "Alex", amount_minor: 5000, currency: "PLN", opened_date: "2026-09-01", direction: "owed_to_me" });
    createDebt(db, { person: "Bo", amount_minor: 3000, currency: "PLN", opened_date: "2026-09-02", direction: "i_owe" });
    createDebt(db, { person: "Cy", amount_minor: 1000, currency: "EUR", opened_date: "2026-09-03", direction: "owed_to_me" });
    createDebt(db, { person: "Dee", amount_minor: 9999, currency: "PLN", opened_date: "2026-08-01", settled_date: "2026-08-20" });
    expect(debtTotals(listDebts(db))).toEqual([
      { currency: "EUR", owed_to_me_minor: 1000, i_owe_minor: 0 },
      { currency: "PLN", owed_to_me_minor: 5000, i_owe_minor: 3000 },
    ]);
  });

  test("isOverdue", () => {
    const { db } = seed();
    const overdue = createDebt(db, { person: "Alex", amount_minor: 5000, currency: "PLN", opened_date: "2026-08-01", due_date: "2026-09-01" });
    const future = createDebt(db, { person: "Bo", amount_minor: 5000, currency: "PLN", opened_date: "2026-08-01", due_date: "2026-09-20" });
    const openEnded = createDebt(db, { person: "Cy", amount_minor: 5000, currency: "PLN", opened_date: "2026-08-01" });
    expect(isOverdue(overdue, "2026-09-10")).toBe(true);
    expect(isOverdue(future, "2026-09-10")).toBe(false);
    expect(isOverdue(openEnded, "2026-09-10")).toBe(false);
    const settled = { ...overdue, settled_date: "2026-09-05" };
    expect(isOverdue(settled, "2026-09-10")).toBe(false);
  });

  test("settleDebt writes a transaction with the right sign and links it", () => {
    const { db, acc } = seed();
    const owedToMe = createDebt(db, { person: "Alex", amount_minor: 5000, currency: "PLN", opened_date: "2026-08-01", account_id: acc.id, notes: "lunch" });
    const saved1 = settleDebt(db, owedToMe.id, { day: "2026-09-10", writeTransaction: true });
    expect(saved1?.settled_date).toBe("2026-09-10");
    expect(saved1?.transaction_id).toBeTruthy();
    const tx1 = getRow(db, "transactions", saved1!.transaction_id!)!;
    expect(tx1.amount_minor).toBe(5000);
    expect(tx1.payee).toBe("Alex");
    expect(tx1.notes).toBe("lunch");
    expect(tx1.source).toBe("debt");
    expect(tx1.account_id).toBe(acc.id);

    const iOwe = createDebt(db, { person: "Bo", amount_minor: 3000, currency: "PLN", opened_date: "2026-08-01", account_id: acc.id, direction: "i_owe" });
    const saved2 = settleDebt(db, iOwe.id, { day: "2026-09-10", writeTransaction: true });
    const tx2 = getRow(db, "transactions", saved2!.transaction_id!)!;
    expect(tx2.amount_minor).toBe(-3000);
  });

  test("settleDebt without writeTransaction just marks it settled; no account means no transaction either", () => {
    const { db } = seed();
    const noAccount = createDebt(db, { person: "Cy", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01" });
    const saved = settleDebt(db, noAccount.id, { day: "2026-09-10", writeTransaction: true });
    expect(saved?.settled_date).toBe("2026-09-10");
    expect(saved?.transaction_id).toBeNull();
    expect(listRows(db, "transactions")).toHaveLength(0);
  });

  test("settleDebt returns null for a missing or already-settled debt", () => {
    const { db } = seed();
    const settled = createDebt(db, { person: "Alex", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01", settled_date: "2026-09-01" });
    expect(settleDebt(db, settled.id, { day: "2026-09-10" })).toBeNull();
    expect(settleDebt(db, "missing", { day: "2026-09-10" })).toBeNull();
  });

  test("plannedDebtNotifications: a reminder the day before and a due notification, skipping settled/notify-off/out-of-horizon debts", () => {
    const { db } = seed();
    const due = createDebt(db, { person: "Alex", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01", due_date: "2026-09-15" });
    createDebt(db, { person: "Bo", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01", due_date: "2026-09-20", settled_date: "2026-09-05" });
    createDebt(db, { person: "Cy", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01", due_date: "2026-09-25", notify: 0 });
    createDebt(db, { person: "Dee", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01", due_date: "2027-01-01" });
    const planned = plannedDebtNotifications(listDebts(db), "2026-09-10");
    expect(planned).toEqual([
      { debt_id: due.id, fire_day: "2026-09-14", kind: "reminder" },
      { debt_id: due.id, fire_day: "2026-09-15", kind: "due" },
    ]);
  });

  test("a debt reminds at 08:00 unless it says otherwise, and the time survives a round trip", () => {
    const { db } = seed();
    const dflt = createDebt(db, { person: "Alex", amount_minor: 1000, currency: "PLN", opened_date: "2026-09-01", due_date: "2026-09-15" });
    expect(dflt.notify_time).toBe(DEFAULT_DEBT_NOTIFY_TIME);
    expect(getRow(db, "debts", dflt.id)!.notify_time).toBe("08:00");
    const evening = createDebt(db, { person: "Bo", amount_minor: 1000, currency: "PLN", opened_date: "2026-09-01", due_date: "2026-09-15", notify_time: "19:30" });
    expect(getRow(db, "debts", evening.id)!.notify_time).toBe("19:30");
  });

  test("plannedDebtNotifications skips the reminder when the due day is tomorrow but the reminder day is already past", () => {
    const { db } = seed();
    const due = createDebt(db, { person: "Alex", amount_minor: 1000, currency: "PLN", opened_date: "2026-08-01", due_date: "2026-09-10" });
    const planned = plannedDebtNotifications(listDebts(db), "2026-09-10");
    expect(planned).toEqual([{ debt_id: due.id, fire_day: "2026-09-10", kind: "due" }]);
  });

  test("payments pointed at a debt pay it off, and settle it once they cover it", () => {
    const { db, acc } = seed();
    const loan = createDebt(db, { person: "Bank", amount_minor: 10000, currency: "PLN", opened_date: "2026-08-01", direction: "i_owe" });
    createTransaction(db, { account_id: acc.id, date: "2026-09-05T10:00:00Z", amount_minor: -4000, debt_id: loan.id });
    expect(debtPaid(db, getRow(db, "debts", loan.id)!)).toBe(4000);
    expect(settleIfPaid(db, loan.id, "2026-09-05")).toBe(false);
    createTransaction(db, { account_id: acc.id, date: "2026-09-06T10:00:00Z", amount_minor: 500, debt_id: loan.id });
    expect(debtPaid(db, getRow(db, "debts", loan.id)!)).toBe(4000);
    createTransaction(db, { account_id: acc.id, date: "2026-10-05T10:00:00Z", amount_minor: -6000, debt_id: loan.id });
    expect(settleIfPaid(db, loan.id, "2026-10-05")).toBe(true);
    expect(getRow(db, "debts", loan.id)!.settled_date).toBe("2026-10-05");
    expect(debtChoices(db).map((d) => d.id)).toEqual([]);
    expect(debtChoices(db, loan.id).map((d) => d.id)).toEqual([loan.id]);
  });

  test("settling writes only what the linked payments left, and links it", () => {
    const { db, acc } = seed();
    const lent = createDebt(db, { person: "Alex", amount_minor: 5000, currency: "PLN", opened_date: "2026-08-01", direction: "owed_to_me", account_id: acc.id });
    createTransaction(db, { account_id: acc.id, date: "2026-09-01T10:00:00Z", amount_minor: 2000, debt_id: lent.id });
    const done = settleDebt(db, lent.id, { day: "2026-09-10", writeTransaction: true })!;
    const tx = getRow(db, "transactions", done.transaction_id!)!;
    expect(tx.amount_minor).toBe(3000);
    expect(tx.debt_id).toBe(lent.id);
  });

  test("categorySpend can leave debt payments out", () => {
    const { db, acc } = seed();
    const loan = createDebt(db, { person: "Bank", amount_minor: 10000, currency: "PLN", opened_date: "2026-08-01", direction: "i_owe" });
    createTransaction(db, { account_id: acc.id, date: "2026-09-05T10:00:00Z", amount_minor: -4000, debt_id: loan.id });
    createTransaction(db, { account_id: acc.id, date: "2026-09-05T11:00:00Z", amount_minor: -1000 });
    expect(categorySpend(db, "2026-09-01", "2026-10-01").reduce((a, s) => a + s.spent_minor, 0)).toBe(-5000);
    expect(categorySpend(db, "2026-09-01", "2026-10-01", undefined, { exceptDebts: true }).reduce((a, s) => a + s.spent_minor, 0)).toBe(-1000);
  });
});

describe("one ledger of people (v29)", () => {
  const ppl = (db: ReturnType<typeof openBunDb>) => {
    const ola = createPerson(db, { name: "Ola" }), max = createPerson(db, { name: "Max" });
    return { ola, max, names: new Map([[ola.id, "Ola"], [max.id, "Max"]]) };
  };

  test("a debt typed by name finds its person, or one is made with the same id on every phone", () => {
    const { db } = seed();
    const ola = createPerson(db, { name: "Ola" });
    const a = createDebt(db, { person: " ola ", amount_minor: 100, currency: "PLN", opened_date: "2026-01-01" });
    const b = createDebt(db, { person: "Bo", amount_minor: 100, currency: "PLN", opened_date: "2026-01-01" });
    for (const stmt of debtPeopleSql()) db.run(stmt);
    expect(getRow(db, "debts", a.id)!.person_id).toBe(ola.id);
    expect(getRow(db, "debts", b.id)!.person_id).toBe("debt:bo");
    expect(getRow(db, "people", "debt:bo")!.updated_at).toBe(1);
  });

  test("a person's balance is their shares and their open debts together", () => {
    const { db, acc } = seed();
    const { ola, names } = ppl(db);
    createTransaction(db, { account_id: acc.id, date: "2026-01-02T12:00:00Z", amount_minor: -4000, person_id: ola.id });
    recordOwe(db, { debtor: SELF, creditor: ola.id, amount_minor: 1500, currency: "PLN", day: "2026-01-03", names });
    expect(personBalances(db, ola.id)).toEqual([{ person_id: ola.id, currency: "PLN", owed_minor: 2500 }]);
    expect(personHistory(db, ola.id).map((l) => [l.kind, l.balance_minor])).toEqual([["share", 4000], ["iOwe", 2500]]);
  });

  test("paying back covers the oldest debt first, counts under its category, and settles it", () => {
    const { db, acc } = seed();
    const { ola, names } = ppl(db);
    const food = createCategory(db, { name: "Food" });
    const first = recordOwe(db, { debtor: SELF, creditor: ola.id, amount_minor: 1000, currency: "PLN", day: "2026-01-01", category_id: food.id, names })!;
    const second = recordOwe(db, { debtor: SELF, creditor: ola.id, amount_minor: 3000, currency: "PLN", day: "2026-01-05", names })!;
    let rest = 0;
    payDebts(db, { personId: ola.id, name: "Ola", currency: "PLN", amount_minor: 2000, theyPaid: false, accountId: acc.id, date: "2026-02-01T12:00:00Z", day: "2026-02-01", repayRest: (r) => { rest = r; } });
    expect(rest).toBe(0);
    expect(getRow(db, "debts", first.id)!.settled_date).toBe("2026-02-01");
    expect(debtLeft(db, getRow(db, "debts", second.id)!)).toBe(2000);
    expect(categorySpend(db, "2026-02-01", "2026-03-01", undefined, { exceptDebts: true }).find((c) => c.category_id === food.id)?.spent_minor).toBe(-1000);
    expect(personBalances(db, ola.id)[0]!.owed_minor).toBe(-2000);
  });

  test("what others owe each other nets per pair and settles in the fewest payments", () => {
    const { db } = seed();
    const { ola, max, names } = ppl(db);
    const ira = createPerson(db, { name: "Ira" });
    recordOwe(db, { debtor: ola.id, creditor: max.id, amount_minor: 5000, currency: "EUR", day: "2026-01-01", names });
    recordOwe(db, { debtor: max.id, creditor: ola.id, amount_minor: 2000, currency: "EUR", day: "2026-01-02", names });
    recordOwe(db, { debtor: max.id, creditor: ira.id, amount_minor: 3000, currency: "EUR", day: "2026-01-02", names });
    expect(listDebts(db)).toEqual([]);
    const pairs = pairBalances(listBetween(db));
    expect(pairs.map((p) => [p.debtor, p.creditor, p.owed_minor]).sort()).toEqual([[max.id, ira.id, 3000], [ola.id, max.id, 3000]].sort());
    expect(settleUpPlan(pairs)).toEqual([{ debtor: ola.id, creditor: ira.id, currency: "EUR", owed_minor: 3000 }]);
  });

  test("letting go closes what they owe in debts too", () => {
    const { db } = seed();
    const { ola, names } = ppl(db);
    const d = recordOwe(db, { debtor: ola.id, creditor: SELF, amount_minor: 700, currency: "PLN", day: "2026-01-01", names })!;
    expect(letItGo(db, ola.id, "PLN", { day: "2026-02-02" })).toBe(700);
    expect(getRow(db, "debts", d.id)!.settled_date).toBe("2026-02-02");
    expect(personBalances(db, ola.id)).toEqual([]);
    expect(personHistory(db, ola.id).map((l) => l.kind)).toEqual(["owesMe", "closed"]);
  });

  test("allocate fills the oldest first and hands back the rest", () => {
    expect(allocate([{ id: "a", left: 100 }, { id: "b", left: 50 }], 120)).toEqual({ parts: [{ id: "a", amount_minor: 100 }, { id: "b", amount_minor: 20 }], rest: 0 });
    expect(allocate([{ id: "a", left: 10 }], 30)).toEqual({ parts: [{ id: "a", amount_minor: 10 }], rest: 20 });
  });
});
