import { expect, test } from "bun:test";
import { clearances, holdClearance, toastBottom } from "../src/lib/floatClear";

test("the toast stands above the highest floating control on screen, never lower than its own place", () => {
  expect(toastBottom(106, [])).toBe(106);
  expect(toastBottom(106, [140])).toBe(140 + 8);
  expect(toastBottom(106, [140, 220])).toBe(220 + 8);
  expect(toastBottom(106, [60])).toBe(106);
});

test("a control that goes away stops lifting the toast, and letting go twice is harmless", () => {
  const release = holdClearance(200);
  const other = holdClearance(150);
  expect(clearances()).toEqual([200, 150]);
  release();
  release();
  expect(clearances()).toEqual([150]);
  other();
  expect(clearances()).toEqual([]);
});
