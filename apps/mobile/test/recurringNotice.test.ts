import { expect, test } from "bun:test";
import { recurringNotice, recurringNoticeSettled } from "../src/lib/recurringNotice";

const rule = { deleted: 0, active: 1, next_date: "2026-12-10" };

test("a notice names its rule and occurrence, in its data or in its confirm link", () => {
  expect(recurringNotice({ rule_id: "r1", occurrence: "2026-12-10" })).toEqual({ rule: "r1", occurrence: "2026-12-10" });
  expect(recurringNotice({ url: "kopiyka://recurring/confirm?id=r1&occurrence=2026-12-10" })).toEqual({ rule: "r1", occurrence: "2026-12-10" });
  expect(recurringNotice({ url: "kopiyka://transactions" })).toBeNull();
  expect(recurringNotice(undefined)).toBeNull();
});

test("a notice is settled once its occurrence is paid or skipped", () => {
  const n = { rule: "r1", occurrence: "2026-12-10" };
  expect(recurringNoticeSettled(n, rule)).toBe(false);
  expect(recurringNoticeSettled(n, { ...rule, next_date: "2027-01-10" })).toBe(true);
  expect(recurringNoticeSettled(n, { ...rule, deleted: 1 })).toBe(true);
  expect(recurringNoticeSettled(n, { ...rule, active: 0 })).toBe(true);
  expect(recurringNoticeSettled(n, null)).toBe(true);
});

test("an earlier occurrence still waiting keeps its notice", () => {
  expect(recurringNoticeSettled({ rule: "r1", occurrence: "2026-11-10" }, { ...rule, next_date: "2026-11-10" })).toBe(false);
});
