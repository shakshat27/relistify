// Offline evaluation. Never calls an API.
//  1. Linter golden set (evals/lint-cases.json): per-case pass/fail, plus
//     how many expected findings fired (recall) and how many traps stayed
//     quiet (false-positive checks).
//  2. Pipeline: the fake provider on briefs that contain risky seller claims;
//     counts rule errors before and after autofix + repair.
import { readFileSync } from "node:fs";
import path from "node:path";
import { lintDraft } from "../src/lib/lint";
import { generateMaster } from "../src/lib/pipeline";
import { FakeProvider } from "../src/lib/providers";
import type { Brief, ListingDraft } from "../src/lib/types";

type Case = { id: string; brand?: string; patch: Partial<ListingDraft>; expect: string[]; forbid: string[] };
const file = JSON.parse(readFileSync(path.join(__dirname, "..", "evals", "lint-cases.json"), "utf-8")) as {
  base: ListingDraft;
  brand: string;
  cases: Case[];
};

let hits = 0;
let expected = 0;
let trapsQuiet = 0;
let traps = 0;
const failed: string[] = [];

for (const c of file.cases) {
  const draft = { ...file.base, ...c.patch };
  const found = new Set(
    lintDraft(draft, { brand: c.brand ?? file.brand }).filter((f) => f.severity !== "info").map((f) => f.rule)
  );
  const missing = c.expect.filter((r) => !found.has(r));
  const wrong = c.forbid.includes("*") ? [...found] : c.forbid.filter((r) => found.has(r));
  hits += c.expect.length - missing.length;
  expected += c.expect.length;
  if (c.forbid.length) {
    traps++;
    if (!wrong.length) trapsQuiet++;
  }
  const ok = !missing.length && !wrong.length;
  if (!ok) failed.push(c.id);
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.id}${missing.length ? `  missing: ${missing}` : ""}${wrong.length ? `  unexpected: ${wrong}` : ""}`);
}

console.log(`\nLinter: ${file.cases.length - failed.length}/${file.cases.length} cases pass`);
console.log(`  expected findings that fired: ${hits}/${expected}`);
console.log(`  false-positive traps that stayed quiet: ${trapsQuiet}/${traps}`);

const briefs: Brief[] = [
  {
    productName: "Insulated Steel Water Bottle", brand: "AuraSip", category: "Sports Water Bottles",
    features: ["keeps drinks cold 24 hours", "leak-proof flip lid"],
    differentiators: ["antibacterial lid coating", "free shipping on every order"],
  },
  {
    productName: "Bamboo Cutting Board Set", brand: "Kitchly", category: "Cutting Boards",
    features: ["three sizes", "juice groove"], differentiators: ["eco-friendly bamboo", "#1 rated by chefs"],
  },
  {
    productName: "Ergonomic Office Chair", brand: "Postura", category: "Office Chairs",
    features: ["adjustable lumbar support", "breathable mesh back"], differentiators: ["relieves back pain"],
  },
  {
    productName: "LED Desk Lamp", brand: "Lumen", category: "Desk Lamps",
    features: ["five brightness levels", "USB-C charging port"], differentiators: [],
  },
];

async function pipeline() {
  const provider = new FakeProvider();
  let before = 0;
  let after = 0;
  console.log("\nPipeline (offline fake provider):");
  for (const b of briefs) {
    const r = await generateMaster(provider, b);
    const e0 = r.initialFindings.filter((f) => f.severity === "error").length;
    const e1 = r.findings.filter((f) => f.severity === "error").length;
    before += e0;
    after += e1;
    console.log(`  ${b.brand.padEnd(8)} errors ${e0} -> ${e1}  (repairs: ${r.meta.repairs})`);
  }
  console.log(`  total rule errors: ${before} -> ${after}`);
  console.log("  (The fake provider's repair drops the flagged bullets and sentences; this measures the loop, not copy quality.)");
  if (failed.length || after) process.exit(1);
}

pipeline();
