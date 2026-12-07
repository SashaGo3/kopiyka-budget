import { expect, test } from "bun:test";
import { rangePick } from "../src/lib/rangePick";

const order = ["a", "b", "c", "d", "e"];

test("sliding from one line to another ticks every line between them", () => {
  expect([...rangePick(order, new Set(), "b", "d", true)].sort()).toEqual(["b", "c", "d"]);
  expect([...rangePick(order, new Set(), "d", "b", true)].sort()).toEqual(["b", "c", "d"]);
});

test("starting on a ticked line unticks the range and leaves the rest as it was", () => {
  expect([...rangePick(order, new Set(["a", "b", "c", "e"]), "c", "b", false)].sort()).toEqual(["a", "e"]);
});

test("sliding back shrinks the range to what the finger still covers", () => {
  expect([...rangePick(order, new Set(["e"]), "a", "b", true)].sort()).toEqual(["a", "b", "e"]);
});

test("a line that is not in the list changes nothing", () => {
  const base = new Set(["a"]);
  expect(rangePick(order, base, "a", "zz", true)).toBe(base);
});
