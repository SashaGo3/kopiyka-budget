import { expect, test } from "bun:test";
import { pageAfterSwipe } from "../../src/kit/pageSwipe";

test("a swipe past a third, or a flick, turns one page, never past the ends", () => {
  expect(pageAfterSwipe(0, 3, -150, 0, 400)).toBe(1);
  expect(pageAfterSwipe(1, 3, 40, 0, 400)).toBe(1);
  expect(pageAfterSwipe(1, 3, 40, 900, 400)).toBe(0);
  expect(pageAfterSwipe(2, 3, -300, -900, 400)).toBe(2);
  expect(pageAfterSwipe(0, 3, 300, 0, 400)).toBe(0);
});
