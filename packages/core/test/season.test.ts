import { expect, test } from "bun:test";
import { inSeason, seasonStep, themeOffered } from "../src/season";

const at = (iso: string) => new Date(`${iso}T12:00:00`);

test("the season runs from 1 December to the end of January", () => {
  expect(inSeason(at("2026-11-30"))).toBe(false);
  expect(inSeason(at("2026-12-01"))).toBe(true);
  expect(inSeason(at("2027-01-31"))).toBe(true);
  expect(inSeason(at("2027-02-01"))).toBe(false);
});

test("on the first launch of the season the festive theme replaces whatever was chosen, and the choice is kept", () => {
  expect(seasonStep({ theme: "siri", before: null, applied: null }, at("2026-12-01"))).toEqual({ theme: "santa", before: "siri", applied: "2026" });
  expect(seasonStep({ theme: null, before: null, applied: null }, at("2027-01-10"))).toEqual({ theme: "santa", before: "", applied: "2026" });
});

test("a theme picked during the season is left alone", () => {
  expect(seasonStep({ theme: "siri", before: "graphite", applied: "2026" }, at("2026-12-20"))).toBeNull();
  expect(seasonStep({ theme: "santa", before: "graphite", applied: "2026" }, at("2027-01-20"))).toBeNull();
});

test("from 1 February the festive theme gives way to the one chosen before, or the default", () => {
  expect(seasonStep({ theme: "santa", before: "tadeusz", applied: "2026" }, at("2027-02-01"))).toEqual({ theme: "tadeusz", before: null });
  expect(seasonStep({ theme: "santa", before: null, applied: "2026" }, at("2027-03-01"))).toEqual({ theme: "", before: null });
  expect(seasonStep({ theme: "siri", before: "graphite", applied: "2026" }, at("2027-02-01"))).toBeNull();
});

test("next December the festive theme comes back once more", () => {
  expect(seasonStep({ theme: "siri", before: null, applied: "2026" }, at("2027-12-01"))).toEqual({ theme: "santa", before: "siri", applied: "2027" });
});

test("the festive theme is offered only in season; the others always", () => {
  expect(themeOffered("santa", at("2026-12-05"))).toBe(true);
  expect(themeOffered("santa", at("2027-06-05"))).toBe(false);
  expect(themeOffered("siri", at("2027-06-05"))).toBe(true);
});
