import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lintDraft } from "../src/lib/lint";
import type { ListingDraft } from "../src/lib/types";

type Case = { id: string; brand?: string; patch: Partial<ListingDraft>; expect: string[]; forbid: string[] };
const golden = JSON.parse(readFileSync(path.join(__dirname, "..", "evals", "lint-cases.json"), "utf-8")) as {
  base: ListingDraft;
  brand: string;
  cases: Case[];
};

describe("linter golden set", () => {
  it.each(golden.cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const found = lintDraft({ ...golden.base, ...c.patch }, { brand: c.brand ?? golden.brand })
      .filter((f) => f.severity !== "info")
      .map((f) => f.rule);
    for (const r of c.expect) expect(found).toContain(r);
    if (c.forbid.includes("*")) expect(found).toEqual([]);
    else for (const r of c.forbid) expect(found).not.toContain(r);
  });
});
