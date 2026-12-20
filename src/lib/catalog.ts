import { CsvError, parseCsv, toCsv } from "./csv";
import { lintDraft, summarize, words } from "./lint";
import type { ListingDraft, Sku, Variant } from "./types";

export const MAX_SKUS = 2000;
export const MAX_ATTRIBUTES = 8;

/**
 * Catalog CSV: one row per SKU. A "sku" column is required (any case); every
 * other column is a variant attribute such as Color or Size, kept in order.
 */
export function parseCatalog(text: string): Sku[] {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new CsvError("Need a header row and at least one SKU row");
  const header = rows[0].map((h) => h.trim());
  const skuCol = header.findIndex((h) => /^(seller[ _-]?)?sku$/i.test(h));
  if (skuCol === -1) throw new CsvError('Header needs a "sku" column');
  const attrCols = header.map((h, i) => ({ h, i })).filter(({ h, i }) => i !== skuCol && h);
  if (attrCols.length > MAX_ATTRIBUTES) throw new CsvError(`At most ${MAX_ATTRIBUTES} attribute columns`);
  if (rows.length - 1 > MAX_SKUS) throw new CsvError(`At most ${MAX_SKUS} SKUs per project`);

  const seen = new Set<string>();
  return rows.slice(1).map((r, n) => {
    const sku = (r[skuCol] ?? "").trim();
    if (!sku) throw new CsvError(`Row ${n + 2} has no SKU`);
    if (sku.length > 40) throw new CsvError(`Row ${n + 2}: SKU longer than 40 characters`);
    if (seen.has(sku.toLowerCase())) throw new CsvError(`Duplicate SKU "${sku}" on row ${n + 2}`);
    seen.add(sku.toLowerCase());
    const attributes: Record<string, string> = {};
    for (const { h, i } of attrCols) {
      const value = (r[i] ?? "").trim();
      if (value.length > 100) throw new CsvError(`Row ${n + 2}: "${h}" is longer than 100 characters`);
      if (value) attributes[h] = value;
    }
    return { sku, attributes };
  });
}

/**
 * One master listing, adapted to one SKU. Deterministic and free: the variant
 * values are appended to the title (skipping any the master already names),
 * and added to search terms. Bullets and description are shared, as they are
 * for Amazon variation children. Over-limit titles are reported, never cut.
 */
export function composeVariant(master: ListingDraft, sku: Sku, brand?: string): Variant {
  const masterWords = new Set(words(master.title));
  const values = Object.values(sku.attributes).filter((v) => {
    const w = words(v);
    return w.length && !w.every((x) => masterWords.has(x));
  });
  const title = values.length ? `${master.title.trim()}, ${values.join(", ")}` : master.title.trim();

  const titleWords = new Set(words(title));
  const existing = new Set(words(master.searchTerms));
  const extra = Object.values(sku.attributes)
    .flatMap(words)
    .filter((w) => !titleWords.has(w) && !existing.has(w));
  const searchTerms = [master.searchTerms.trim(), ...new Set(extra)].filter(Boolean).join(" ");

  const draft: ListingDraft = { ...master, title, searchTerms };
  return { sku: sku.sku, attributes: sku.attributes, draft, findings: lintDraft(draft, { brand }) };
}

export function composeVariants(master: ListingDraft, skus: Sku[], brand?: string): Variant[] {
  return skus.map((s) => composeVariant(master, s, brand));
}

/** Flat-file style export: one row per SKU, plus lint counts to review before upload. */
export function exportCsv(variants: Variant[]): string {
  const attrNames = [...new Set(variants.flatMap((v) => Object.keys(v.attributes)))];
  const header = [
    "sku",
    ...attrNames,
    "item_name",
    "bullet_point1",
    "bullet_point2",
    "bullet_point3",
    "bullet_point4",
    "bullet_point5",
    "product_description",
    "generic_keywords",
    "lint_errors",
    "lint_warnings",
    "lint_rules",
  ];
  const rows = variants.map((v) => {
    const s = summarize(v.findings);
    const bullets = Array.from({ length: 5 }, (_, i) => v.draft.bullets[i] ?? "");
    return [
      v.sku,
      ...attrNames.map((a) => v.attributes[a] ?? ""),
      v.draft.title,
      ...bullets,
      v.draft.description,
      v.draft.searchTerms,
      String(s.errors),
      String(s.warnings),
      [...new Set(v.findings.filter((f) => f.severity !== "info").map((f) => f.rule))].join(" "),
    ];
  });
  return toCsv([header, ...rows]);
}
