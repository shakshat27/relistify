import { describe, expect, it } from "vitest";
import { lintDraft } from "../src/lib/lint";
import { compare, guessType, measure, NORMS } from "../src/lib/norms";
import { cleanDraft } from "./fixtures";

describe("real listing norms", () => {
  it("has ordered ranges from enough listings for every type", () => {
    expect(NORMS.length).toBeGreaterThan(20);
    for (const n of NORMS) {
      expect(n.listings).toBeGreaterThanOrEqual(40);
      for (const [a, b, c] of [n.titleChars, n.bulletCount, n.bulletChars, n.totalChars]) expect(a <= b && b <= c).toBe(true);
    }
  });
  it("measures only filled bullets", () => {
    expect(measure({ title: " abc ", bullets: ["12345", " ", "123"] })).toEqual({ titleChars: 3, bulletCount: 2, bulletChars: 4, totalChars: 8 });
    expect(measure({ title: "", bullets: [] }).bulletChars).toBe(0);
  });
  it("matches a category only when the names overlap", () => {
    expect(guessType("Office Chairs")).toBe("Chair");
    expect(guessType("Zebra saddles")).toBeNull();
  });
  it("says when a draft is outside the usual range", () => {
    const r = compare({ title: "x".repeat(400), bullets: ["a"] }, "Chair")!;
    expect(r.rows[0].verdict).toBe("high");
    expect(r.rows[2].verdict).toBe("low");
    expect(compare(cleanDraft, "No such type")).toBeNull();
  });
  it("treats extra bullets as a warning, as real listings often have more than five", () => {
    const f = lintDraft({ ...cleanDraft, bullets: [...cleanDraft.bullets, "One more", "And another"] }).filter((x) => x.rule === "bullets.count");
    expect(f.map((x) => x.severity)).toEqual(["warning"]);
  });
});
