/// <reference types="bun" />
import { expect, test } from "bun:test";
import { typedAmountParts } from "../src/lib/typedAmount";

test("whole amount: caret before a grey ,00 that is not underlined", () => {
  expect(typedAmountParts("583,00", "583", ",")).toEqual({ whole: "583", sep: ",", fraction: "00", decimals: false, caretInFraction: false });
});
test("typed cents are underlined and the caret follows them", () => {
  expect(typedAmountParts("583,97", "583.97", ",")).toEqual({ whole: "583", sep: ",", fraction: "97", decimals: true, caretInFraction: true });
  expect(typedAmountParts("583,00", "583.", ",").decimals).toBe(true);
});
test("cents that came with the value count as decimals even while typing the whole part", () => {
  const p = typedAmountParts("583,97", "583.97", ",", true);
  expect(p.decimals).toBe(true);
  expect(p.caretInFraction).toBe(false);
});
test("only the last operand of a calculation decides", () => {
  expect(typedAmountParts("15,00", "12.5+2", ",").caretInFraction).toBe(false);
});
test("an amount without a decimal separator is all whole", () => {
  expect(typedAmountParts("0", "", ",")).toEqual({ whole: "0", sep: "", fraction: "", decimals: false, caretInFraction: false });
});
