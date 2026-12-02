/// <reference types="bun" />
/**
 * The kit's raised look (src/kit/press.ts, DESIGN.md rule 11): where a pressed face goes, which
 * colours it is drawn in, and which style keys place it rather than draw it.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXTRUDE, PRESS_IN_MS, PRESS_OUT_MS, SWITCH, pressTravel, raisedRoles, splitPlacement } from "../../src/kit/press";

describe("press", () => {
  test("a pressed face slides the whole way into its extrusion, down and to the right", () => {
    for (const size of Object.keys(EXTRUDE) as (keyof typeof EXTRUDE)[]) {
      expect(pressTravel(size, false)).toEqual(EXTRUDE[size]);
      expect(EXTRUDE[size].x).toBeGreaterThan(0);
      expect(EXTRUDE[size].y).toBeGreaterThan(EXTRUDE[size].x - 0.01);
    }
  });

  test("under Reduce Motion nothing travels", () => {
    for (const size of Object.keys(EXTRUDE) as (keyof typeof EXTRUDE)[]) expect(pressTravel(size, true)).toEqual({ x: 0, y: 0 });
  });

  test("feedback stays inside DESIGN.md's 70–240 ms", () => {
    for (const ms of [PRESS_IN_MS, PRESS_OUT_MS, SWITCH.ms]) { expect(ms).toBeGreaterThanOrEqual(70); expect(ms).toBeLessThanOrEqual(240); }
  });

  test("the accent sits on deep, everything else on edge; text on a filled face is onTint", () => {
    expect(raisedRoles("accent")).toEqual({ face: "tint", under: "deep", text: "onTint" });
    expect(raisedRoles("plain")).toEqual({ face: "card", under: "edge", text: "label" });
    expect(raisedRoles("danger")).toEqual({ face: "red", under: "edge", text: "onTint" });
  });

  test("the switch knob ends where the track does", () => {
    expect(SWITCH.pad * 2 + SWITCH.knob + SWITCH.travel).toBe(SWITCH.width);
  });
});

describe("splitPlacement", () => {
  test("margins and size place the wrapper; padding and colour draw the face", () => {
    const { outer, face } = splitPlacement({ marginHorizontal: 16, flex: 1, padding: 12, backgroundColor: "red", borderWidth: 1 });
    expect(outer).toEqual({ marginHorizontal: 16, flex: 1 });
    expect(face).toEqual({ padding: 12, backgroundColor: "red", borderWidth: 1, flexGrow: 1 });
  });

  test("a face grows to the wrapper's minimum height, so a key's text never spills out of it", () => {
    expect(splitPlacement({ minHeight: 50 }).face).toEqual({ flexGrow: 1, minHeight: 50 });
  });

  test("a face with nothing sizing the wrapper is left to its content", () => {
    expect(splitPlacement({ paddingVertical: 4 }).face).toEqual({ paddingVertical: 4 });
    expect(splitPlacement(undefined)).toEqual({ outer: {}, face: {} });
  });
});

describe("the kit", () => {
  const dir = join(import.meta.dir, "..", "..", "src", "kit");
  test("never reads a theme colour into a module-level style sheet (constants/theme.ts: use themed)", () => {
    const offenders = readdirSync(dir).filter((f) => f.endsWith(".tsx")).filter((f) => {
      const src = readFileSync(join(dir, f), "utf8");
      const sheet = src.match(/const styles = (themed\(\(\) => )?StyleSheet\.create\(\{[\s\S]*?\n\}\)/);
      return sheet && !sheet[1] && /\bC\.\w+/.test(sheet[0]);
    });
    expect(offenders).toEqual([]);
  });
});

test("the tab indicator sits over its slot, inside the bar's padding", () => {
  const { TAB_BAR: T, tabIndicatorX: at } = require("../../src/kit/press") as typeof import("../../src/kit/press");
  expect(at(0, 80, T.pad)).toBe(T.pad);
  expect(at(3, 80, T.pad)).toBe(T.pad + 240);
  expect(at(-1, 80, T.pad)).toBe(T.pad);
});
