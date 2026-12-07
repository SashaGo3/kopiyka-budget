import { expect, test } from "bun:test";
import { rateBetween, shopName } from "../src/display";

test("shopName drops phone numbers and calms a shouted name", () => {
  expect(shopName("DR. MAX ONLINE, +48717119888")).toBe("Dr. Max Online");
  expect(shopName("BIEDRONKA 1234 WARSZAWA")).toBe("Biedronka 1234 Warszawa");
  expect(shopName("KFC BP ORLEN")).toBe("KFC BP Orlen");
  expect(shopName("АТБ МАРКЕТ")).toBe("АТБ Маркет");
});

test("shopName leaves a name a person wrote alone", () => {
  expect(shopName("Claude Code - докупив 5 баксів")).toBe("Claude Code - докупив 5 баксів");
  expect(shopName("iCloud+")).toBe("iCloud+");
  expect(shopName("")).toBe("");
});

test("rateBetween always says how many of the cheaper currency one of the dearer costs", () => {
  expect(rateBetween(249600, "PLN", 60000, "USD")).toEqual({ from: "USD", to: "PLN", rate: 4.16 });
  expect(rateBetween(-60000, "USD", 249600, "PLN")).toEqual({ from: "USD", to: "PLN", rate: 4.16 });
  expect(rateBetween(0, "USD", 100, "PLN")).toBeNull();
});
