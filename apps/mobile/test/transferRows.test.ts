/// <reference types="bun" />
import { expect, test } from "bun:test";
import { pairTransfers } from "../src/lib/transferRows";

const leg = (id: string, transfer_id: string | null, amount_minor: number, account_name: string, currency = "PLN") => ({ id, transfer_id, amount_minor, currency, account_name });

test("both legs of a transfer become one row, out of the account it left", () => {
  const rows = pairTransfers([leg("in", "t1", 1882_75, "Main"), leg("x", null, -500, "Main"), leg("out", "t1", -500_00, "Dollars", "USD")]);
  expect(rows.map((r) => r.id)).toEqual(["x", "out"]);
  expect(rows[1]).toMatchObject({ to_account: "Main", to_amount: 1882_75, to_currency: "PLN" });
});

test("one leg alone (a list filtered to one account) stays as it is", () => {
  const rows = pairTransfers([leg("out", "t1", -100, "Main")]);
  expect(rows).toEqual([leg("out", "t1", -100, "Main")]);
});
