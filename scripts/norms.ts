// Rebuilds src/lib/norms.json from the "dev" half of ABO and checks it on the untouched "test" half.
//   npm run norms -- <folder with abo-listings.tar unpacked>
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ALL_TYPES, measure, METRICS, type Metric, type Norm, type Range } from "../src/lib/norms";
import { realListings } from "./reality";

const MIN_LISTINGS = 40;
const folder = process.argv[2];
if (!folder) throw new Error("usage: npm run norms -- <unpacked ABO folder>");
const metrics = Object.keys(METRICS) as Metric[];

function byType(half: "dev" | "test") {
  const out = new Map<string, Record<Metric, number>[]>();
  for (const r of realListings(folder, half)) out.set(r.type, [...(out.get(r.type) ?? []), measure(r.draft)]);
  return out;
}
const at = (sorted: number[], q: number) => sorted[Math.round(q * (sorted.length - 1))];
const range = (rows: Record<Metric, number>[], m: Metric): Range => {
  const v = rows.map((r) => r[m]).sort((a, b) => a - b);
  return [at(v, 0.1), at(v, 0.5), at(v, 0.9)];
};
const NAMES: Record<string, string> = { FINEEARRING: "Earring", FINERING: "Ring", FINENECKLACEBRACELETANKLET: "Necklace, bracelet or anklet" };
const nice = (t: string) => (NAMES[t] ?? t).toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const norms: Norm[] = [];
const raw = new Map<string, string>();
for (const [type, rows] of byType("dev")) {
  if (rows.length < MIN_LISTINGS || !type) continue;
  raw.set(nice(type), type);
  norms.push({ type: nice(type), listings: rows.length, ...Object.fromEntries(metrics.map((m) => [m, range(rows, m)])) } as Norm);
}
norms.sort((a, b) => a.type.localeCompare(b.type));

const test = byType("test");
for (const m of metrics) {
  let inside = 0;
  let n = 0;
  for (const norm of norms) for (const r of test.get(raw.get(norm.type)!) ?? []) {
    n++;
    if (r[m] >= norm[m][0] && r[m] <= norm[m][2]) inside++;
  }
  console.log(`${METRICS[m].padEnd(24)} ${((100 * inside) / n).toFixed(1)}% of ${n} unseen listings fall in their type's range (at least 80% expected)`);
}
const everything = [...byType("dev").values()].flat();
const all = { type: ALL_TYPES, listings: everything.length, ...Object.fromEntries(metrics.map((m) => [m, range(everything, m)])) } as Norm;
const about = "10th, 50th and 90th percentile per product type. From Amazon Berkeley Objects (ABO), (c) Amazon.com, CC BY 4.0, https://amazon-berkeley-objects.s3.amazonaws.com/index.html. Changed: only these statistics are kept.";
writeFileSync(path.join(__dirname, "..", "src", "lib", "norms.json"),
  `{\n"about": ${JSON.stringify(about)},\n"types": [\n${[all, ...norms].map((n) => JSON.stringify(n)).join(",\n")}\n]\n}\n`);
console.log(`${norms.length} product types written`);
