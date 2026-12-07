/// <reference types="bun" />
import { expect, test } from "bun:test";
import { monthOnly } from "../src/lib/monthFilter";

const f = { type: null, accounts: ["a"], categories: ["c"], tags: ["t"], payees: [], places: [], from: "0000", to: "2026-12-01", q: "", pending: null, upcoming: true, recurring: null };

test("the Transactions tab keeps what a filter says and drops when it says it", () => {
  expect(monthOnly(f)).toEqual({ ...f, from: null, to: null, upcoming: null });
});
