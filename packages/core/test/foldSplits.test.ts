import { describe, expect, test } from "bun:test";
import { foldSplits } from "../src/statement";

const row = (id: string, amount: number, split_of: string | null = null, tags: string[] = []) => ({ id, split_of, amount_minor: amount, friends_minor: 0, tag_ids: JSON.stringify(tags) });

describe("foldSplits", () => {
  test("the parts of a split become one row at the head's place, with the total and every tag once", () => {
    const rows = [row("coffee", -1400), row("pets", -2000, "head", ["una"]), row("home", -4640, "head", ["flat"]), row("head", -12000), row("taxi", -2300)];
    const out = foldSplits(rows);
    expect(out.map((r) => r.id)).toEqual(["coffee", "head", "taxi"]);
    expect(out[1]).toMatchObject({ amount_minor: -18640, tag_ids: JSON.stringify(["flat", "una"]) });
    expect(out[1]!.parts!.map((r) => r.id)).toEqual(["head", "home", "pets"]);
  });

  test("a filter that leaves one part shows it as an ordinary row", () => {
    const out = foldSplits([row("pets", -2000, "head", ["una"])]);
    expect(out).toEqual([row("pets", -2000, "head", ["una"])]);
  });

  test("two parts without their head still fold together", () => {
    const out = foldSplits([row("pets", -2000, "head"), row("home", -4640, "head")]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "home", amount_minor: -6640 });
  });
});
