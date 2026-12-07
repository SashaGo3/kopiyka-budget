import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MIGRATION_PROMPT } from "../src/migrationPrompt";

test("the prompt the app copies is the one in docs/migrate-with-ai.md", () => {
  const doc = readFileSync(new URL("../../../docs/migrate-with-ai.md", import.meta.url), "utf8");
  expect(doc.match(/````text\n([\s\S]*?)\n````/)?.[1]).toBe(MIGRATION_PROMPT);
});
