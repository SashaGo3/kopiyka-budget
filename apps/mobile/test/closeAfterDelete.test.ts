import { expect, test } from "bun:test";
import { sheetsToClose } from "../src/lib/closeAfterDelete";

const tabs = { name: "(tabs)" };
const entry = (id: string) => ({ name: "transaction/[id]", params: { id } });
const receipt = (id: string) => ({ name: "receipt/[id]", params: { id } });

test("deleting from the entry sheet opened over that entry's receipt closes both sheets at once", () => {
  expect(sheetsToClose([tabs, receipt("a"), entry("a")], ["a"])).toBe(2);
  expect(sheetsToClose([tabs, receipt("b"), entry("a")], ["a", "b"])).toBe(2);
});

test("only the entry sheet closes when nothing under it shows a deleted entry", () => {
  expect(sheetsToClose([tabs, entry("a")], ["a"])).toBe(1);
  expect(sheetsToClose([tabs, receipt("x"), entry("a")], ["a"])).toBe(1);
  expect(sheetsToClose([entry("a")], ["a"])).toBe(1);
});
