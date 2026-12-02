import { describe, expect, test } from "bun:test";
import { hhmm, nearestIndex, offsetOf, snapValue, valueAt, wheelIndex, wheelValues } from "../../src/kit/controlsModel";

describe("slider", () => {
  test("snaps to steps from min, inside the range, without float noise", () => {
    expect(snapValue(0.26, 0, 10, 0.25)).toBe(0.25);
    expect(snapValue(7.3, 0, 12, 0.5)).toBe(7.5);
    expect(snapValue(-3, 1, 40, 1)).toBe(1);
    expect(snapValue(99, 1, 40, 1)).toBe(40);
    expect(snapValue(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3);
  });
  test("position and value are each other's inverse at the steps", () => {
    for (const v of [1, 10, 25, 40]) expect(valueAt(offsetOf(v, 300, 1, 40), 300, 1, 40, 1)).toBe(v);
    expect(offsetOf(0, 300, 0, 10)).toBe(0);
    expect(offsetOf(10, 300, 0, 10)).toBe(300);
  });
  test("an unmeasured track reads as the minimum", () => {
    expect(valueAt(50, 0, 5, 10, 1)).toBe(5);
    expect(offsetOf(5, 300, 5, 5)).toBe(0);
  });
});

describe("time wheel", () => {
  test("rows", () => {
    expect(wheelValues("hour")).toHaveLength(24);
    expect(wheelValues("minute")).toHaveLength(60);
    expect(wheelValues("minute", 5).slice(0, 3)).toEqual([0, 5, 10]);
  });
  test("an offset rests on the nearest row, clamped", () => {
    expect(wheelIndex(0, 44, 24)).toBe(0);
    expect(wheelIndex(44 * 7 + 20, 44, 24)).toBe(7);
    expect(wheelIndex(44 * 7 + 23, 44, 24)).toBe(8);
    expect(wheelIndex(-80, 44, 24)).toBe(0);
    expect(wheelIndex(99999, 44, 24)).toBe(23);
  });
  test("a minute between steps goes to the closest", () => {
    expect(nearestIndex(wheelValues("minute", 5), 17)).toBe(3);
    expect(nearestIndex(wheelValues("minute", 5), 18)).toBe(4);
  });
  test("HH:MM", () => expect(hhmm(7, 5)).toBe("07:05"));
});
