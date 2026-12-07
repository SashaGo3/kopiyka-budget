import { expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createTransaction, getRow, photoInUse, photoNames, remove, save, startTrip } from "../src";
import { eventLook, guessEventIcon } from "../src/eventIcons";
import { tripYears } from "../src/trips";
import { ICON_CATALOG } from "../src/icons";

test("an event's name picks its icon, in English, Polish and Ukrainian, by whole words", () => {
  expect(guessEventIcon("Ola's birthday")?.icon).toBe("birthday.cake.fill");
  expect(guessEventIcon("Urodziny Maksa")?.icon).toBe("birthday.cake.fill");
  expect(guessEventIcon("День народження мами")?.icon).toBe("birthday.cake.fill");
  expect(guessEventIcon("Весілля Олі")?.icon).toBe("heart.fill");
  expect(guessEventIcon("Porto: cat café tour")?.icon).toBe("cat.fill");
  expect(guessEventIcon("Rome trip")?.icon).toBe("airplane");
  expect(guessEventIcon("Vacation in Italy")?.icon).toBe("airplane");
  expect(guessEventIcon("Narty w Alpach")?.icon).toBe("figure.skiing.downhill");
  expect(guessEventIcon("Catering for the office")).toBeNull();
  expect(guessEventIcon("Ola Wishes")).toBeNull();
});

test("every icon an event can wear is one the icon picker offers", () => {
  const known = new Set(ICON_CATALOG.map((i) => i.name));
  const names = ["birthday", "wedding", "xmas", "new year", "concert", "opera", "ski", "camping", "beach", "hike", "cruise", "marathon", "graduation", "baby", "moving", "dinner", "cat", "dog", "conference", "gifts", "party", "trip"];
  for (const n of names) expect(known.has(guessEventIcon(n)!.icon)).toBe(true);
  for (let i = 0; i < 40; i++) expect(known.has(eventLook({ id: `id-${i}` }, null).icon)).toBe(true);
});

test("a chosen icon wins, an unknown one is ignored, and the guess for nothing is stable per event", () => {
  expect(eventLook({ id: "a", icon: "sailboat.fill" }, "Birthday").icon).toBe("sailboat.fill");
  expect(eventLook({ id: "a", icon: "not.a.symbol" }, "Birthday").icon).toBe("birthday.cake.fill");
  expect(eventLook({ id: "same" }, "Ola Wishes")).toEqual(eventLook({ id: "same" }, "Ola Wishes"));
  const seen = new Set(Array.from({ length: 30 }, (_, i) => eventLook({ id: `e${i}` }, null).icon));
  expect(seen.size).toBeGreaterThan(3);
});

test("an event's photo counts as in use and travels with backups like a receipt's", () => {
  const db = openBunDb(); migrate(db);
  const acc = createAccount(db, { name: "Main", currency: "EUR" });
  const tx = createTransaction(db, { account_id: acc.id, date: "2026-12-04T10:00:00", amount_minor: -300, photo: "receipt.jpg" });
  const { budget } = startTrip(db, { name: "Rome", currency: "EUR", amount_minor: 0, ends: "2026-12-10" });
  save(db, "budgets", { ...getRow(db, "budgets", budget.id)!, photo: "rome.jpg" });
  expect(photoInUse(db, "rome.jpg")).toBe(true);
  expect(photoInUse(db, "rome.jpg", budget.id)).toBe(false);
  expect(photoNames(db, { live: true }).sort()).toEqual(["receipt.jpg", "rome.jpg"]);
  remove(db, "budgets", budget.id);
  remove(db, "transactions", tx.id);
  expect(photoInUse(db, "rome.jpg")).toBe(false);
  expect(photoNames(db, { live: true })).toEqual([]);
  expect(photoNames(db).sort()).toEqual(["receipt.jpg", "rome.jpg"]);
});

test("past events group by the year they started, newest first, with a total per currency", () => {
  const years = tripYears([
    { starts: "2025-07-01", currency: "EUR", spent_minor: 500 },
    { starts: "2026-03-10", currency: "PLN", spent_minor: 900 },
    { starts: "2026-11-02", currency: "EUR", spent_minor: 300 },
    { starts: "2026-01-05", currency: "EUR", spent_minor: 200 },
  ]);
  expect(years.map((y) => y.year)).toEqual(["2026", "2025"]);
  expect(years[0]!.items.map((x) => x.starts)).toEqual(["2026-11-02", "2026-03-10", "2026-01-05"]);
  expect(years[0]!.totals).toEqual([{ currency: "PLN", minor: 900 }, { currency: "EUR", minor: 500 }]);
  expect(years[1]!.totals).toEqual([{ currency: "EUR", minor: 500 }]);
  expect(tripYears([])).toEqual([]);
});
