/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { DOUBLE_TAP_MS, currentTabTap } from "../../src/kit/tabGestures";

describe("tapping the tab you are on", () => {
  test("a shrunk bar only grows back, and that tap starts no double tap", () => {
    expect(currentTabTap(true, null, "budgets", 1000)).toEqual({ action: "expand", last: null });
    expect(currentTabTap(false, null, "budgets", 1100).action).toBe("none");
  });

  test("two taps close together are a double tap; slower ones are two single taps", () => {
    const first = currentTabTap(false, null, "insights", 1000);
    expect(first.action).toBe("none");
    expect(currentTabTap(false, first.last, "insights", 1000 + DOUBLE_TAP_MS).action).toBe("double");
    expect(currentTabTap(false, first.last, "insights", 1001 + DOUBLE_TAP_MS).action).toBe("none");
  });

  test("taps on two different tabs never make a double tap", () => {
    const first = currentTabTap(false, null, "insights", 1000);
    expect(currentTabTap(false, first.last, "budgets", 1100).action).toBe("none");
  });
});
