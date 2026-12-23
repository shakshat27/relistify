// How often do our rules complain about listings that were really live on Amazon?
//   npm run reality -- <folder with abo-listings.tar unpacked> [dev|test] [rule to show examples of]
//
// Data: Amazon Berkeley Objects (ABO), CC BY 4.0, https://amazon-berkeley-objects.s3.amazonaws.com/index.html
// "dev" is the half the rules may be corrected on; "test" is only for reporting. Nothing is uploaded.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { lintDraft } from "../src/lib/lint";
import type { ListingDraft } from "../src/lib/types";

type Tagged = { language_tag?: string; value: string };
type Row = {
  item_id: string; country?: string; marketplace?: string; product_type?: { value: string }[];
  brand?: Tagged[]; item_name?: Tagged[]; bullet_point?: Tagged[]; item_keywords?: Tagged[];
};
export type RealListing = { id: string; type: string; brand: string; draft: ListingDraft };

const english = (x?: Tagged[]) => (x ?? []).filter((v) => v.language_tag === "en_US").map((v) => v.value);

/** US listings in English with a title and bullets, one per distinct title and bullets (colour variants repeat). */
export function realListings(folder: string, half: "dev" | "test"): RealListing[] {
  const dir = path.join(folder, "listings", "metadata");
  const seen = new Set<string>();
  const out: RealListing[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json.gz")).sort()) {
    for (const line of gunzipSync(readFileSync(path.join(dir, file))).toString("utf-8").split("\n")) {
      if (!line) continue;
      const r = JSON.parse(line) as Row;
      if (r.country !== "US" || r.marketplace !== "Amazon") continue;
      const [title] = english(r.item_name);
      const bullets = english(r.bullet_point);
      if (!title || !bullets.length) continue;
      // Split by the bullets, so variants of one product never land in both halves.
      const family = createHash("sha256").update(bullets.join("\n")).digest();
      if ((family[0] % 2 ? "test" : "dev") !== half) continue;
      const key = `${title}\n${bullets.join("\n")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: r.item_id, type: r.product_type?.[0]?.value ?? "", brand: english(r.brand)[0] ?? r.brand?.[0]?.value ?? "",
        draft: { title, bullets, description: "", searchTerms: "", imageGuidance: [] },
      });
    }
  }
  return out;
}

function main() {
  const [folder, half = "dev", show] = process.argv.slice(2);
  if (!folder) throw new Error("usage: npm run reality -- <unpacked ABO folder> [dev|test] [rule]");
  const rows = realListings(folder, half === "test" ? "test" : "dev");
  const hit = new Map<string, number>();
  const words = new Map<string, number>();
  let withError = 0;
  const examples: string[] = [];
  for (const r of rows) {
    // ABO has no backend search terms field and few descriptions, so those rules are left out.
    const found = lintDraft(r.draft, { brand: r.brand }).filter((f) => f.field !== "description" && f.field !== "searchTerms");
    if (found.some((f) => f.severity === "error")) withError++;
    for (const id of new Set(found.map((f) => `${f.severity.padEnd(7)} ${f.rule}`))) hit.set(id, (hit.get(id) ?? 0) + 1);
    for (const f of found.filter((f) => f.rule === show)) {
      const m = (f.match ?? "").toLowerCase();
      words.set(m, (words.get(m) ?? 0) + 1);
      const text = f.field === "title" ? r.draft.title : r.draft.bullets[f.index ?? 0];
      const at = Math.max(0, text.indexOf(f.match ?? "") - 45);
      examples.push(`[${r.type}] …${text.slice(at, at + 130)}…`);
    }
  }
  console.log(`${rows.length} real US listings (${half} half); ${withError} have an error (${((100 * withError) / rows.length).toFixed(1)}%)`);
  for (const [id, n] of [...hit].sort((a, b) => b[1] - a[1])) console.log(`${((100 * n) / rows.length).toFixed(2).padStart(6)}%  ${String(n).padStart(5)}  ${id}`);
  if (show) {
    console.log([...words].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([w, n]) => `${w} ${n}`).join(" | "));
    const step = Math.max(1, Math.floor(examples.length / 25));
    for (let i = 0; i < examples.length && i / step < 25; i += step) console.log("  ", examples[i]);
  }
}

if (process.argv[1]?.endsWith("reality.ts")) main();
