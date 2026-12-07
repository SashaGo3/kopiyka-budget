/// <reference types="bun" />
import { expect, test } from "bun:test";
import { clampLogPoint, logSpotPoint, nearestLogSpot, parseLogSpot } from "../src/lib/logSpot";

const room = { width: 390, bottom: 700, lift: 160, edge: 16, size: 70 };

test("a drag never takes the button off the screen, and lets go onto the nearest spot", () => {
  expect(clampLogPoint({ x: -200, y: 2000 }, room)).toEqual({ x: 16, y: 700 });
  expect(clampLogPoint({ x: 900, y: -50 }, room)).toEqual({ x: 304, y: 540 });
  expect(nearestLogSpot({ x: 170, y: 560 }, room)).toEqual({ x: "center", y: "high" });
  expect(nearestLogSpot({ x: 290, y: 690 }, room)).toEqual({ x: "right", y: "low" });
});

test("a room narrower than the button still keeps it on screen", () => {
  expect(logSpotPoint({ x: "right", y: "high" }, { ...room, width: 60, bottom: 100 })).toEqual({ x: 16, y: 0 });
});

test("an unknown stored value is the default", () => {
  expect(parseLogSpot("middle-ish")).toEqual({ x: "right", y: "low" });
  expect(parseLogSpot("left-high")).toEqual({ x: "left", y: "high" });
});
