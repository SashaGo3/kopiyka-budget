import { describe, expect, test } from "bun:test";
import { solveTransfer, touchField } from "../src/transferAmounts";

const solve = (o: Partial<Parameters<typeof solveTransfer>[0]>) => solveTransfer({ from: null, to: null, rate: null, typed: [], market: null, ...o });

describe("the three figures of a transfer", () => {
  test("nothing typed: only the market rate to show", () => {
    expect(solve({ market: 4 })).toEqual({ from: null, to: null, rate: 4, rateFrom: "market" });
  });

  test("the sent amount leads and the received follows at the market rate", () => {
    expect(solve({ from: 500, typed: ["from"], market: 3.7655 })).toMatchObject({ from: 500, to: 1882.75, rateFrom: "market" });
  });

  test("the received amount can lead just as well", () => {
    expect(solve({ to: 1882.75, typed: ["to"], market: 3.7655 })).toMatchObject({ from: 500, to: 1882.75 });
  });

  test("both amounts typed stand as typed, and the rate is what they imply", () => {
    const r = solve({ from: 600, to: 2436.06, typed: ["from", "to"], market: 4.0741 });
    expect(r).toMatchObject({ from: 600, to: 2436.06, rateFrom: "implied" });
    expect(r.rate).toBeCloseTo(4.0601, 4);
  });

  test("a typed rate converts whichever amount was typed", () => {
    expect(solve({ from: 600, rate: 4.0601, typed: ["from", "rate"], market: 4.0741 })).toMatchObject({ from: 600, to: 2436.06, rate: 4.0601, rateFrom: "typed" });
    expect(solve({ to: 2436.06, rate: 4.0601, typed: ["to", "rate"], market: 4.0741 })).toMatchObject({ from: 600, to: 2436.06, rateFrom: "typed" });
  });

  test("only the last two edits count: typing the rate after both amounts recomputes the older one", () => {
    expect(solve({ from: 1, to: 2436.06, rate: 4.0601, typed: ["from", "to", "rate"] })).toMatchObject({ from: 600, to: 2436.06 });
  });

  test("without a rate the other side is unknown, never invented", () => {
    expect(solve({ from: 500, typed: ["from"], market: null })).toMatchObject({ from: 500, to: null, rate: null });
    expect(solve({ to: 10, typed: ["to"], market: 0 })).toMatchObject({ from: null, to: 10 });
    expect(solve({ from: 1, rate: Number.NaN, typed: ["from", "rate"], market: null })).toMatchObject({ from: 1, to: null });
  });

  test("a stale figure on a side that is not leading is ignored", () => {
    expect(solve({ from: 500, to: 9999, typed: ["from"], market: 2 })).toMatchObject({ from: 500, to: 1000 });
  });

  test("touching a field moves it to the end", () => {
    expect(touchField(["from", "to"], "from")).toEqual(["to", "from"]);
    expect(touchField(["from", "to"], "rate")).toEqual(["from", "to", "rate"]);
  });
});
