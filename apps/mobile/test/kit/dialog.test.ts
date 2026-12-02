/// <reference types="bun" />
/**
 * The kit's dialogs (src/kit/dialogModel.ts): which way the buttons go, which one is filled, what a
 * tap outside does, and that they come one at a time. Plus the guard that keeps UIKit's alert, action
 * sheet and switch out of the app now that the kit draws its own.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { alertLayout, createQueue, scrimAction, sheetRows, STACK_AFTER_CHARS, type DialogButton } from "../../src/kit/dialogModel";

const cancel: DialogButton = { text: "Cancel", style: "cancel" };
const del: DialogButton = { text: "Delete", style: "destructive" };
const save: DialogButton = { text: "Save" };

describe("alertLayout", () => {
  test("two short buttons share a row, Cancel on the left", () => {
    const l = alertLayout([del, cancel], 6);
    expect(l.stacked).toBe(false);
    expect(l.order).toEqual([cancel, del]);
    expect(l.main).toBe(del);
  });

  test("three buttons stack, Cancel last", () => {
    const l = alertLayout([cancel, save, del], 6);
    expect(l.stacked).toBe(true);
    expect(l.order).toEqual([save, del, cancel]);
  });

  test("a long label stacks even two", () => {
    expect(alertLayout([cancel, { text: "x".repeat(STACK_AFTER_CHARS + 1) }], STACK_AFTER_CHARS + 1).stacked).toBe(true);
  });

  test("the preferred button is the filled one", () => {
    const pref = { text: "Keep", isPreferred: true };
    expect(alertLayout([pref, save, cancel], 4).main).toBe(pref);
  });
});

describe("outside the dialog", () => {
  test("a tap outside is Cancel when there is one, and nothing when there is not", () => {
    let hit = "";
    expect(scrimAction({ id: 1, kind: "alert", title: "t", buttons: [{ text: "Close" }] })).toBeNull();
    scrimAction({ id: 1, kind: "alert", title: "t", buttons: [{ ...cancel, onPress: () => { hit = "cancel"; } }, del] })!();
    expect(hit).toBe("cancel");
    let picked = -1;
    scrimAction({ id: 2, kind: "sheet", options: ["A", "Cancel"], cancelIndex: 1, destructive: [], disabled: [], onPick: (i) => { picked = i; } })!();
    expect(picked).toBe(1);
  });

  test("a sheet lists every option but Cancel, flagged as asked", () => {
    expect(sheetRows({ kind: "sheet", options: ["Edit", "Delete", "Cancel"], cancelIndex: 2, destructive: [1], disabled: [0], onPick: () => {} }))
      .toEqual([{ index: 0, text: "Edit", destructive: false, disabled: true }, { index: 1, text: "Delete", destructive: true, disabled: false }]);
  });
});

test("dialogs come one at a time, in order", () => {
  const q = createQueue();
  const a = q.push({ kind: "alert", title: "first", buttons: [] });
  q.push({ kind: "alert", title: "second", buttons: [] });
  expect(q.top()?.kind === "alert" && q.top()?.id).toBe(a);
  q.close(a);
  expect(q.top()?.kind === "alert" ? (q.top() as { title: string }).title : "").toBe("second");
});

test("UIKit's alert, action sheet and switch are drawn by the kit only", () => {
  const SRC = join(import.meta.dir, "..", "..", "src");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
  const offenders = files(SRC).filter((f) => !relative(SRC, f).startsWith("kit")).filter((f) => {
    const m = readFileSync(f, "utf8").match(/import \{([^}]*)\} from "react-native";/);
    return m && /\b(Alert|ActionSheetIOS|Switch)\b/.test(m[1]!);
  }).map((f) => relative(SRC, f));
  expect(offenders).toEqual([]);
});

test("SwiftUI's date picker and slider are drawn by the kit only (DayCalendar, TimeWheel, Slider)", () => {
  const SRC = join(import.meta.dir, "..", "..", "src");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
  const offenders = files(SRC).filter((f) => {
    const m = readFileSync(f, "utf8").match(/import \{([^}]*)\} from "@expo\/ui\/swift-ui";/);
    return m && /\b(DatePicker|Slider)\b/.test(m[1]!);
  }).map((f) => relative(SRC, f));
  expect(offenders).toEqual([]);
});
