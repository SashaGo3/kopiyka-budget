/// <reference types="bun" />
import { expect, test } from "bun:test";
import { caretSide, typedAmountParts } from "../src/lib/typedAmount";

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

test("dragging left moves the caret from the cents to the whole part, right moves it back", () => {
  expect(caretSide("583.97", false, -40, 28)).toEqual({ whole: true, addPoint: false });
  expect(caretSide("583.97", true, 40, 28)).toEqual({ whole: false, addPoint: false });
  expect(caretSide("583.97", true, -40, 28)).toBeNull();
  expect(caretSide("583.97", false, 10, 28)).toBeNull();
});
test("dragging right on a whole number starts the cents", () => {
  expect(caretSide("583", false, 40, 28)).toEqual({ whole: false, addPoint: true });
  expect(caretSide("583", false, -40, 28)).toBeNull();
});
test("with no number typed yet there is no caret to move", () => {
  expect(caretSide("", false, 40, 28)).toBeNull();
  expect(caretSide("−", false, 40, 28)).toBeNull();
  expect(caretSide("12+", false, 40, 28)).toBeNull();
});
