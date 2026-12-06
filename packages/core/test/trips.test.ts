import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createBudget, createCategory, createTag, createTransaction, createTransfer, listRows, tagIdsOf } from "../src/repo";
import { activeBudgets, budgetRows } from "../src/insights";
import { activeTrip, activeTripTagId, daySpan, addPastTrip, endFinishedTrips, tripKind, daysBetween, defaultTripEnd, endTrip, listTrips, nameWithDay, renameTrip, startTrip, tagTransactions, tripStats, withTripTag } from "../src/trips";
import { getRow, save } from "../src/repo";

function seed() {
  const db = openBunDb(); migrate(db);
  const pln = createAccount(db, { name: "Main", currency: "PLN" });
  const eur = createAccount(db, { name: "Cash EUR", currency: "EUR" });
  const food = createCategory(db, { name: "Food" });
  const hotel = createCategory(db, { name: "Hotels" });
  return { db, pln, eur, food, hotel };
}

describe("travel mode", () => {
  test("start creates the tag and a once-budget; only one trip runs at a time", () => {
    const { db } = seed();
    expect(activeTrip(db)).toBeNull();
    const { budget, tag } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 100000, ends: "2026-09-14", today: "2026-09-08" });
    expect(tag.name).toBe("Rome");
    expect(budget).toMatchObject({ tag_id: tag.id, period: "once", starts: "2026-09-08", ends: "2026-09-14", ended: null, category_id: null, account_id: null });
    expect(activeTripTagId(db, "2026-09-08")).toBe(tag.id);
    expect(withTripTag(db, [], "2026-09-08")).toEqual([tag.id]);
    expect(withTripTag(db, [tag.id, "x"], "2026-09-08")).toEqual([tag.id, "x"]);
    expect(() => startTrip(db, { name: "Paris", currency: "EUR", amount_minor: 1, ends: "2026-09-20" })).toThrow();
    expect(activeBudgets(db, "2026-10-01", null)).toHaveLength(0);
  });

  test("what a trip paid for is the trip's, not the month budgets'", () => {
    const { db, pln, food } = seed();
    createBudget(db, { currency: "PLN", amount_minor: 300000, starts: "2026-09-01" });
    createBudget(db, { currency: "PLN", amount_minor: 100000, starts: "2026-09-01", category_ids: JSON.stringify([food.id]) });
    const { tag } = startTrip(db, { name: "Rome", currency: "PLN", amount_minor: 500000, ends: "2026-09-14", today: "2026-09-08" });
    const other = createTag(db, { name: "work" });
    createTransaction(db, { account_id: pln.id, date: "2026-09-09T12:00:00+02:00", amount_minor: -4000, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    createTransaction(db, { account_id: pln.id, date: "2026-09-10T12:00:00+02:00", amount_minor: -1500, category_id: food.id, tag_ids: JSON.stringify([other.id]) });
    createBudget(db, { currency: "PLN", amount_minor: 20000, starts: "2026-09-01", tag_id: other.id });
    const rows = budgetRows(db, { start: "2026-09-01", end: "2026-10-01", budgetAccount: null });
    expect(rows.map((r) => r.spent_minor)).toEqual([1500, 1500, 1500]);
    createBudget(db, { currency: "PLN", amount_minor: 10000, starts: "2026-09-01", tag_id: tag.id });
    expect(budgetRows(db, { start: "2026-09-01", end: "2026-10-01", budgetAccount: null }).find((r) => r.budget.tag_id === tag.id)?.spent_minor).toBe(4000);
  });

  test("a recurring payment is never the trip's, even carrying its tag", () => {
    const { db, pln, food } = seed();
    createBudget(db, { currency: "PLN", amount_minor: 300000, starts: "2026-09-01" });
    const { budget, tag } = startTrip(db, { name: "Rome", currency: "PLN", amount_minor: 500000, ends: "2026-09-14", today: "2026-09-08" });
    createTransaction(db, { account_id: pln.id, date: "2026-09-09T12:00:00+02:00", amount_minor: -4000, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    const sub = createTransaction(db, { account_id: pln.id, date: "2026-09-10T12:00:00+02:00", amount_minor: -2999, tag_ids: JSON.stringify([tag.id]), recurring_id: "rule-1" });
    expect(tripStats(db, budget, { today: "2026-09-10" }).spent_minor).toBe(4000);
    expect(budgetRows(db, { start: "2026-09-01", end: "2026-10-01", budgetAccount: null })[0]!.spent_minor).toBe(2999);
    const rent = createTransaction(db, { account_id: pln.id, date: "2026-09-01T09:00:00+02:00", amount_minor: -150000, recurring_id: "rule-2" });
    expect(tagTransactions(db, tag.id, [sub.id, rent.id])).toBe(0);
  });

  test("a payment chosen to stay outside the budget is still the trip's, just not the budget's", () => {
    const { db, pln, hotel, food } = seed();
    const { budget, tag } = startTrip(db, { name: "Rome", currency: "PLN", amount_minor: 100000, starts: "2026-09-08", ends: "2026-09-10", today: "2026-09-08" });
    const flight = createTransaction(db, { account_id: pln.id, date: "2026-08-20T12:00:00+02:00", amount_minor: -60000, category_id: hotel.id, tag_ids: JSON.stringify([tag.id]) });
    createTransaction(db, { account_id: pln.id, date: "2026-09-09T12:00:00+02:00", amount_minor: -10000, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    expect(tripStats(db, budget, { today: "2026-09-09" })).toMatchObject({ spent_minor: 70000, outside_minor: 0, remaining_minor: 30000 });
    save(db, "budgets", { ...getRow(db, "budgets", budget.id)!, outside_ids: JSON.stringify([flight.id]) });
    const chosen = getRow(db, "budgets", budget.id)!;
    const s = tripStats(db, chosen, { today: "2026-09-09" });
    expect(s).toMatchObject({ spent_minor: 10000, outside_minor: 60000, remaining_minor: 90000 });
    expect(s.by_category).toEqual([{ category_id: food.id, spent_minor: 10000 }]);
    expect(s.per_day_minor).toBe(5000);
  });

  test("a past trip is recorded ended, beside the running one", () => {
    const { db } = seed();
    const running = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 1, ends: "2026-09-14", today: "2026-09-08" });
    const { budget } = addPastTrip(db, { name: "Lisbon", currency: "EUR", amount_minor: 90000, starts: "2026-05-01", ends: "2026-05-07" });
    expect(budget).toMatchObject({ period: "once", starts: "2026-05-01", ends: "2026-05-07", ended: "2026-05-07" });
    expect(activeTrip(db)?.id).toBe(running.budget.id);
    expect(listTrips(db)).toHaveLength(2);
  });

  test("a trip set up ahead tags nothing until its first day", () => {
    const { db } = seed();
    const { budget, tag } = startTrip(db, { name: "Wedding", kind: "event", currency: "PLN", amount_minor: 30000, starts: "2026-09-20", ends: "2026-09-20", today: "2026-09-08" });
    expect(activeTrip(db)?.id).toBe(budget.id);
    expect(activeTripTagId(db, "2026-09-08")).toBeNull();
    expect(withTripTag(db, [], "2026-09-19")).toEqual([]);
    expect(withTripTag(db, [], "2026-09-20")).toEqual([tag.id]);
    expect(tripStats(db, budget, { today: "2026-09-08" })).toMatchObject({ days: 1, days_left: 1, allowance_minor: 30000 });
  });

  test("a trip or an event ends on its own once its last day has passed", () => {
    const { db } = seed();
    const { budget, tag } = startTrip(db, { name: "Party", kind: "event", currency: "PLN", amount_minor: 0, starts: "2026-10-02", ends: "2026-10-05", today: "2026-10-01" });
    expect(endFinishedTrips(db, "2026-10-05")).toBe(0);
    expect(activeTripTagId(db, "2026-10-05")).toBe(tag.id);
    expect(activeTripTagId(db, "2026-10-06")).toBeNull();
    expect(endFinishedTrips(db, "2026-10-06")).toBe(1);
    expect(getRow(db, "budgets", budget.id)?.ended).toBe("2026-10-05");
    expect(activeTrip(db)).toBeNull();
    expect(endFinishedTrips(db, "2026-10-07")).toBe(0);
    const rome = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 1, starts: "2026-10-10", ends: "2026-10-14", today: "2026-10-10" });
    endTrip(db, rome.budget.id, "2026-10-12");
    expect(endFinishedTrips(db, "2026-10-20")).toBe(0);
    expect(getRow(db, "budgets", rome.budget.id)?.ended).toBe("2026-10-12");
  });

  test("a trip without a limit only counts what was spent", () => {
    const { db, pln, food } = seed();
    const { budget, tag } = addPastTrip(db, { name: "Wedding", kind: "event", currency: "PLN", amount_minor: 0, starts: "2026-05-01", ends: "2026-05-01" });
    createTransaction(db, { account_id: pln.id, amount_minor: -25000, category_id: food.id, date: "2026-05-01T18:00:00", tag_ids: JSON.stringify([tag.id]) });
    const s = tripStats(db, budget, { today: "2026-05-02" });
    expect(s).toMatchObject({ limited: false, spent_minor: 25000, remaining_minor: 0, allowance_minor: null, over: false });
    const running = startTrip(db, { name: "Rome", currency: "PLN", amount_minor: 0, ends: "2026-09-14", today: "2026-09-08" });
    expect(tripStats(db, running.budget, { today: "2026-09-08" })).toMatchObject({ limited: false, allowance_minor: null, over: false });
  });

  test("an existing tag with the same name is reused, case-insensitively", () => {
    const { db } = seed();
    const old = createTag(db, { name: "rome" });
    const { tag } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 1, ends: "2026-09-14" });
    expect(tag.id).toBe(old.id);
    expect(listRows(db, "tags")).toHaveLength(1);
  });

  test("end keeps the trip as history; a new one can start afterwards", () => {
    const { db } = seed();
    const { budget } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 100000, ends: "2026-09-14", today: "2026-09-08" });
    endTrip(db, budget.id, "2026-09-12");
    expect(activeTrip(db)).toBeNull();
    expect(withTripTag(db, ["a"])).toEqual(["a"]);
    expect(listTrips(db)).toHaveLength(1);
    expect(listTrips(db)[0]!.ended).toBe("2026-09-12");
    startTrip(db, { name: "Paris", currency: "EUR", amount_minor: 1, ends: "2026-10-01", today: "2026-09-20" });
    expect(listTrips(db)).toHaveLength(2);
    expect(listTrips(db)[0]!.ended).toBeNull();
  });

  test("stats: tagged spend in any currency converts with cached rates, transfers and untagged rows do not count", () => {
    const { db, pln, eur, food, hotel } = seed();
    const { budget, tag } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 70000, ends: "2026-09-14", today: "2026-09-08" });
    const tags = JSON.stringify([tag.id]);
    createTransaction(db, { account_id: eur.id, date: "2026-09-08T10:00:00+02:00", amount_minor: -5000, category_id: food.id, tag_ids: tags });
    createTransaction(db, { account_id: eur.id, date: "2026-09-09T10:00:00+02:00", amount_minor: -20000, category_id: hotel.id, tag_ids: tags });
    createTransaction(db, { account_id: pln.id, date: "2026-09-09T12:00:00+02:00", amount_minor: -43000, category_id: food.id, tag_ids: tags });
    createTransaction(db, { account_id: eur.id, date: "2026-09-09T13:00:00+02:00", amount_minor: -9900, category_id: food.id });
    createTransaction(db, { account_id: eur.id, date: "2026-09-09T14:00:00+02:00", amount_minor: 3000, category_id: food.id, tag_ids: tags });
    createTransfer(db, { from_account_id: pln.id, to_account_id: eur.id, date: "2026-09-09T15:00:00+02:00", from_amount_minor: 86000, to_amount_minor: 20000, from_currency: "PLN", to_currency: "EUR", tag_ids: tags });
    let s = tripStats(db, budget, { today: "2026-09-10" });
    expect(s.spent_minor).toBe(25000);
    expect(s.unconverted).toEqual([{ currency: "PLN", minor: 43000 }]);
    db.run(`INSERT INTO exchange_rates(base, quote, day, rate, fetched_at) VALUES ('EUR','PLN','2026-09-09',4.3,0)`);
    s = tripStats(db, budget, { today: "2026-09-10" });
    expect(s.spent_minor).toBe(35000);
    expect(s.unconverted).toEqual([]);
    expect(s.by_category).toEqual([{ category_id: hotel.id, spent_minor: 20000 }, { category_id: food.id, spent_minor: 15000 }]);
    expect(s).toMatchObject({ day: 3, days: 7, days_left: 5, remaining_minor: 35000, per_day_minor: Math.round(35000 / 3), allowance_minor: 7000, active: true, over: false });
    s = tripStats(db, budget, { today: "2026-09-20" });
    expect(s).toMatchObject({ day: 7, days_left: 0, allowance_minor: null, active: true });
    endTrip(db, budget.id, "2026-09-11");
    s = tripStats(db, activeTrip(db) ?? listTrips(db)[0]!, { today: "2026-09-20" });
    expect(s).toMatchObject({ day: 4, days: 4, days_left: 0, active: false });
  });

  test("backfill tags chosen transactions once and skips transfers", () => {
    const { db, eur, pln, food } = seed();
    const { tag } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 1, ends: "2026-09-14" });
    const flight = createTransaction(db, { account_id: eur.id, date: "2026-08-01T10:00:00+02:00", amount_minor: -12000, category_id: food.id, tag_ids: JSON.stringify(["other"]) });
    const tr = createTransfer(db, { from_account_id: pln.id, to_account_id: eur.id, date: "2026-08-02T10:00:00+02:00", from_amount_minor: 100, to_amount_minor: 20, from_currency: "PLN", to_currency: "EUR" });
    expect(tagTransactions(db, tag.id, [flight.id, tr.out.id, "missing"])).toBe(1);
    expect(tagIdsOf(listRows(db, "transactions", "id=?", [flight.id])[0]!)).toEqual(["other", tag.id]);
    expect(tagTransactions(db, tag.id, [flight.id])).toBe(0);
  });

  test("monthly tag budgets count tagged spend in the period, same currency, and sit next to category budgets", () => {
    const { db, eur, food } = seed();
    const tag = createTag(db, { name: "Eating out" });
    createBudget(db, { currency: "EUR", amount_minor: 10000, starts: "2026-09-01", tag_id: tag.id });
    createBudget(db, { currency: "EUR", amount_minor: 50000, starts: "2026-09-01", category_id: food.id });
    createTransaction(db, { account_id: eur.id, date: "2026-09-03T10:00:00+02:00", amount_minor: -3000, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    createTransaction(db, { account_id: eur.id, date: "2026-08-03T10:00:00+02:00", amount_minor: -4000, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    createTransaction(db, { account_id: eur.id, date: "2026-09-04T10:00:00+02:00", amount_minor: -1000, category_id: food.id });
    const rows = budgetRows(db, { start: "2026-09-01", end: "2026-10-01", budgetAccount: null });
    expect(rows).toHaveLength(2);
    const byTag = rows.find((r) => r.budget.tag_id === tag.id)!;
    expect(byTag.spent_minor).toBe(3000);
    expect(byTag.children).toEqual([{ category_id: food.id, spent_minor: 3000 }]);
    expect(rows.find((r) => r.budget.category_id === food.id)!.spent_minor).toBe(4000);
  });

  test("date helpers", () => {
    expect(daysBetween("2026-09-08", "2026-09-14")).toBe(6);
    expect(daysBetween("2026-09-14", "2026-09-08")).toBe(-6);
    expect(defaultTripEnd("2026-09-28")).toBe("2026-09-28");
  });
});

describe("events", () => {
  test("an event is a trip in every number, and only its kind tells them apart", () => {
    const { db, pln, food } = seed();
    const { budget, tag } = startTrip(db, { name: "Birthday", kind: "event", currency: "PLN", amount_minor: 50000, starts: "2026-09-12", ends: "2026-09-12", today: "2026-09-12" });
    createTransaction(db, { account_id: pln.id, date: "2026-09-12T20:00:00+02:00", amount_minor: -30000, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    const stored = getRow(db, "budgets", budget.id)!;
    expect(tripKind(stored)).toBe("event");
    expect(activeTrip(db)?.id).toBe(budget.id);
    expect(tripStats(db, stored, { today: "2026-09-12" })).toMatchObject({ spent_minor: 30000, remaining_minor: 20000, days: 1 });
    const month = createBudget(db, { currency: "PLN", amount_minor: 100000, starts: "2026-09-01" });
    const row = budgetRows(db, { start: "2026-09-01", end: "2026-10-01", budgetAccount: null }).find((r) => r.budget.id === month.id);
    expect(Math.abs(row!.spent_minor)).toBe(0);
  });

  test("since 1.2.0 everything is an event: a new one is written as one, and an old trip reads as one without being rewritten", () => {
    const { db } = seed();
    const { budget } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 1, ends: "2026-09-14", today: "2026-09-08" });
    expect(getRow(db, "budgets", budget.id)!.kind).toBe("event");
    const old = createBudget(db, { currency: "EUR", amount_minor: 1, starts: "2026-05-01", period: "once", kind: "trip" });
    expect(tripKind(getRow(db, "budgets", old.id))).toBe("event");
    expect(getRow(db, "budgets", old.id)!.kind).toBe("trip");
    expect(tripKind({ kind: null })).toBe("event");
  });

  test("renaming a trip renames its tag in place; a name another tag has is refused", () => {
    const { db, pln, food } = seed();
    const { budget, tag } = addPastTrip(db, { name: "Rome", currency: "PLN", amount_minor: 0, starts: "2026-05-01", ends: "2026-05-04" });
    const tx = createTransaction(db, { account_id: pln.id, date: "2026-05-02T12:00:00+02:00", amount_minor: -500, category_id: food.id, tag_ids: JSON.stringify([tag.id]) });
    const renamed = renameTrip(db, budget.id, "  Rome & Naples ");
    expect(renamed).toMatchObject({ id: tag.id, name: "Rome & Naples" });
    expect(tripStats(db, getRow(db, "budgets", budget.id)!).name).toBe("Rome & Naples");
    expect(tagIdsOf(getRow(db, "transactions", tx.id)!)).toEqual([tag.id]);
    createTag(db, { name: "work" });
    expect(() => renameTrip(db, budget.id, "Work")).toThrow();
    expect(() => renameTrip(db, budget.id, " ")).toThrow();
    expect(renameTrip(db, budget.id, "rome & naples").name).toBe("rome & naples");
  });

  test("a day goes after the name once", () => {
    expect(nameWithDay(" Birthday ", "22 Nov 2026")).toBe("Birthday 22 Nov 2026");
    expect(nameWithDay("Birthday 22 Nov 2026", "22 Nov 2026")).toBe("Birthday 22 Nov 2026");
    expect(nameWithDay("", "22 Nov 2026")).toBe("22 Nov 2026");
  });
});

describe("a trip's start and end times", () => {
  const trip = (start_time: string | null, end_time: string | null) => {
    const db = openBunDb(); migrate(db);
    const { budget, tag } = startTrip(db, { name: "Lviv", currency: "PLN", amount_minor: 0, starts: "2026-12-10", ends: "2026-12-12", start_time, end_time });
    return { db, budget, tag };
  };

  test("nothing is tagged before the start time on the first day", () => {
    const { db, tag } = trip("18:00", null);
    expect(activeTripTagId(db, "2026-12-09", "23:00")).toBeNull();
    expect(activeTripTagId(db, "2026-12-10", "17:59")).toBeNull();
    expect(activeTripTagId(db, "2026-12-10", "18:00")).toBe(tag.id);
    expect(activeTripTagId(db, "2026-12-11", "01:00")).toBe(tag.id);
  });

  test("the end time on the last day ends it, and the sweep writes the end then", () => {
    const { db, budget, tag } = trip(null, "10:00");
    expect(activeTripTagId(db, "2026-12-12", "09:59")).toBe(tag.id);
    expect(endFinishedTrips(db, "2026-12-12", "09:59")).toBe(0);
    expect(activeTripTagId(db, "2026-12-12", "10:00")).toBeNull();
    expect(endFinishedTrips(db, "2026-12-12", "10:00")).toBe(1);
    expect(getRow(db, "budgets", budget.id)?.ended).toBe("2026-12-12");
  });

  test("without times a trip runs whole days, as before", () => {
    const { db, tag } = trip(null, null);
    expect(activeTripTagId(db, "2026-12-10", "00:00")).toBe(tag.id);
    expect(activeTripTagId(db, "2026-12-12", "23:59")).toBe(tag.id);
    expect(endFinishedTrips(db, "2026-12-12", "23:59")).toBe(0);
  });
});

describe("daySpan", () => {
  const fmt = (day: string, month: number, year: number | null) => `${day} m${month}${year ? ` ${year}` : ""}`;
  test("a trip's dates in its name are as short as they can be", () => {
    expect(daySpan("2026-12-05", "2026-12-05", "2026-12-06", fmt)).toBe("5 m12");
    expect(daySpan("2026-12-05", "2026-12-12", "2026-12-06", fmt)).toBe("5–12 m12");
    expect(daySpan("2026-11-28", "2026-12-03", "2026-12-06", fmt)).toBe("28 m11 – 3 m12");
    expect(daySpan("2025-12-05", "2025-12-12", "2026-12-06", fmt)).toBe("5–12 m12 2025");
    expect(daySpan("2025-12-30", "2026-01-02", "2026-12-06", fmt)).toBe("30 m12 2025 – 2 m1");
  });
});
