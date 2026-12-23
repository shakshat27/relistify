import { CsvError, detectDelimiter, isBlank, parseRows, toCsv } from "./csv";
import { lintDraft, summarize, words } from "./lint";
import type { ListingDraft, Sku, Variant } from "./types";

export const MAX_SKUS = 2000;
export const MAX_ATTRIBUTES = 8;

/**
 * Catalog CSV: one row per SKU. A "sku" column is required (any case); every
 * other column is a variant attribute such as Color or Size, kept in order.
 * Anything that would lose or misplace a value is an error, not a guess.
 */
export function parseCatalog(text: string): Sku[] {
  const rows = parseRows(text, detectDelimiter(text))
    .map((cells, i) => ({ cells: cells.map((c) => c.trim()), row: i + 1 }))
    .filter((r) => !isBlank(r.cells));
  if (rows.length < 2) throw new CsvError("Need a header row and at least one SKU row");
  const header = rows[0].cells;
  const skuCol = header.findIndex((h) => /^(seller[ _-]?)?sku$/i.test(h));
  if (skuCol === -1) throw new CsvError('Header needs a "sku" column');
  const repeated = header.find((h, i) => h && header.findIndex((x) => x.toLowerCase() === h.toLowerCase()) !== i);
  if (repeated) throw new CsvError(`Column "${repeated}" appears twice in the header`);
  const attrCols = header.map((h, i) => ({ h, i })).filter(({ h, i }) => i !== skuCol && h);
  if (attrCols.length > MAX_ATTRIBUTES) throw new CsvError(`At most ${MAX_ATTRIBUTES} attribute columns`);
  if (rows.length - 1 > MAX_SKUS) throw new CsvError(`At most ${MAX_SKUS} SKUs per project`);

  const seen = new Set<string>();
  return rows.slice(1).map(({ cells, row }) => {
    const sku = cells[skuCol] ?? "";
    if (!sku) throw new CsvError(`Row ${row} has no SKU`);
    if (sku.length > 40) throw new CsvError(`Row ${row}: SKU longer than 40 characters`);
    if (seen.has(sku.toLowerCase())) throw new CsvError(`Duplicate SKU "${sku}" on row ${row}`);
    seen.add(sku.toLowerCase());
    const stray = cells.find((c, i) => c && !header[i]);
    if (stray) {
      throw new CsvError(`Row ${row}: "${stray.slice(0, 40)}" has no column name. If a value contains a comma, put it in quotes: "1,5 L"`);
    }
    const attributes: Record<string, string> = {};
    for (const { h, i } of attrCols) {
      const value = cells[i] ?? "";
      if (value.length > 100) throw new CsvError(`Row ${row}: "${h}" is longer than 100 characters`);
      if (value) attributes[h] = value;
    }
    return { sku, attributes };
  });
}

/** True when `phrase` appears in `text` as consecutive words. */
const hasPhrase = (text: string[], phrase: string[]) =>
  text.some((_, i) => phrase.every((w, j) => text[i + j] === w));

/**
 * One master listing, adapted to one SKU. Deterministic and free: the variant
 * values are appended to the title (skipping any the master already names), and
 * search terms the new title now covers are dropped. Bullets and description
 * are shared, as they are for Amazon variation children. Over-limit titles are
 * reported, never cut.
 */
export function composeVariant(master: ListingDraft, sku: Sku, brand?: string): Variant {
  const masterWords = words(master.title);
  const values = Object.entries(sku.attributes)
    // A bare number means nothing alone, and "24" may already be in "24 Hours".
    .map(([name, value]) => (/^\d+(?:[.,]\d+)?$/.test(value) ? `${name} ${value}` : value))
    .filter((v) => words(v).length && !hasPhrase(masterWords, words(v)));
  const title = [master.title.trim(), ...values].join(", ");

  const added = new Set(values.flatMap(words).filter((w) => !masterWords.includes(w)));
  const searchTerms = master.searchTerms
    .trim()
    .split(/\s+/)
    .filter((term) => !(words(term).length && words(term).every((w) => added.has(w))))
    .join(" ");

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
