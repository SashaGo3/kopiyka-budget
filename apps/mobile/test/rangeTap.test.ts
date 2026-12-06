/// <reference types="bun" />
import { expect, test } from "bun:test";
import { daysTap, rangeTap } from "../src/lib/rangeTap";

test("a second tap makes a range whichever side of the first it falls", () => {
  expect(rangeTap("2026-12-10", null, "2026-12-14")).toEqual(["2026-12-10", "2026-12-14"]);
  expect(rangeTap("2026-12-10", null, "2026-12-05")).toEqual(["2026-12-05", "2026-12-10"]);
  expect(rangeTap("2026-12-10", null, "2026-12-10")).toEqual(["2026-12-10", "2026-12-10"]);
});

test("a tap after a finished range starts a new one", () => {
  expect(rangeTap("2026-12-05", "2026-12-10", "2026-12-01")).toEqual(["2026-12-01", null]);
});

test("a start that may not move past maxStart keeps it and moves the end", () => {
  expect(rangeTap("2026-12-05", "2026-12-10", "2026-12-20", "2026-12-06")).toEqual(["2026-12-05", "2026-12-20"]);
});

test("one chosen day stretches to a tapped day on either side", () => {
  expect(daysTap("2026-12-10", "2026-12-10", "2026-12-14")).toEqual(["2026-12-10", "2026-12-14"]);
  expect(daysTap("2026-12-10", "2026-12-10", "2026-12-05")).toEqual(["2026-12-05", "2026-12-10"]);
  expect(daysTap("2026-12-05", "2026-12-10", "2026-12-07")).toEqual(["2026-12-07", "2026-12-07"]);
  expect(daysTap("2026-12-10", "2026-12-10", "2026-12-14", "2026-12-12")).toEqual(["2026-12-14", "2026-12-14"]);
});
