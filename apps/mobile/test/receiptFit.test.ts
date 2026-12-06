import { expect, test } from "bun:test";
import { linesRoom } from "../src/lib/receiptFit";

test("the lines get whatever the rest of the receipt leaves on screen", () => {
  expect(linesRoom(800, 1900, 1500, 132)).toBe(400);
});

test("on a short screen the lines keep a few rows and the whole receipt scrolls instead", () => {
  expect(linesRoom(560, 1900, 1500, 132)).toBe(160);
  expect(linesRoom(500, 1900, 1500, 132)).toBe(132);
});

test("measuring again after the cap is applied gives the same cap", () => {
  const cap = linesRoom(800, 1900, 1500, 132);
  expect(linesRoom(800, 400 + cap, cap, 132)).toBe(cap);
});
