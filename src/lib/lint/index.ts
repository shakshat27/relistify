import type { Field, Finding, ListingDraft } from "../types";
import { LIMITS, PHRASES, REPEAT_EXEMPT, TITLE_FORBIDDEN_CHARS } from "./rules";

export { LIMITS, RULES } from "./rules";

export type LintOptions = {
  brand?: string;
  limits?: Partial<typeof LIMITS>;
};

const encoder = new TextEncoder();
export const byteLength = (text: string) => encoder.encode(text).length;

/** Lowercase word tokens; keeps internal hyphens, apostrophes and decimals. */
export function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+(?:[-'.][\p{L}\p{N}]+)*/gu) ?? []);
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The title with the brand name removed, so brand characters are not flagged. */
function withoutBrand(title: string, brand?: string) {
  if (!brand?.trim()) return title;
  return title.replace(new RegExp(escapeRegExp(brand.trim()), "gi"), " ");
}

function lintTitle(title: string, brand: string | undefined, L: typeof LIMITS, out: Finding[]) {
  const push = (f: Omit<Finding, "field">) => out.push({ field: "title", ...f });
  const trimmed = title.trim();
  if (!trimmed) {
    push({ rule: "field.empty", severity: "error", message: "Title is empty." });
    return;
  }
  if (trimmed.length > L.titleMaxChars) {
    push({
      rule: "title.length",
      severity: "error",
      message: `Title is ${trimmed.length} characters; the limit is ${L.titleMaxChars}.`,
    });
  } else if (trimmed.length > L.titleRecommendedChars) {
    push({
      rule: "title.mobile",
      severity: "info",
      message: `Title is ${trimmed.length} characters; mobile shows about ${L.titleRecommendedChars}. Front-load the key words.`,
    });
  }

  const unbranded = withoutBrand(trimmed, brand);
  const bad = TITLE_FORBIDDEN_CHARS.filter((c) => unbranded.includes(c));
  if (bad.length) {
    push({
      rule: "title.chars",
      severity: "error",
      message: `Title uses ${bad.join(" ")}, which titles may not contain.`,
      match: bad.join(""),
    });
  }

  const counts = new Map<string, number>();
  for (const w of words(unbranded)) {
    // Articles etc. are exempt, and so are numbers and one-letter unit marks (1 L, 2 x).
    if (REPEAT_EXEMPT.has(w) || /^\d/.test(w) || w.length < 2) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  for (const [w, n] of counts) {
    if (n > L.titleMaxWordRepeats) {
      push({
        rule: "title.repeat",
        severity: "error",
        message: `"${w}" appears ${n} times; at most ${L.titleMaxWordRepeats} allowed.`,
        match: w,
      });
    }
  }

  // ALL-CAPS words of 5+ letters that are not the brand. Short ones (USB, LED, BPA) are acronyms.
  const caps = (unbranded.match(/\b[A-Z]{5,}\b/g) ?? []).filter((w) => !/\d/.test(w));
  if (caps.length) {
    push({
      rule: "title.caps",
      severity: "warning",
      message: `All-caps words in the title: ${[...new Set(caps)].join(", ")}.`,
      match: caps[0],
    });
  }

  if (brand?.trim() && !trimmed.toLowerCase().startsWith(brand.trim().toLowerCase())) {
    push({ rule: "title.brand", severity: "info", message: `Title doesn't start with the brand "${brand.trim()}".` });
  }
}

function lintBullets(bullets: string[], L: typeof LIMITS, out: Finding[]) {
  const filled = bullets.map((b) => b.trim()).filter(Boolean);
  if (filled.length === 0) {
    out.push({ rule: "field.empty", severity: "error", field: "bullets", message: "No bullet points." });
    return;
  }
  if (filled.length !== L.bulletCount) {
    out.push({
      rule: "bullets.count",
      severity: filled.length > L.bulletCount ? "error" : "warning",
      field: "bullets",
      message: `${filled.length} bullet points; Amazon shows ${L.bulletCount}.`,
    });
  }
  bullets.forEach((b, index) => {
    const n = b.trim().length;
    if (n > L.bulletMaxChars) {
      out.push({
        rule: "bullets.length",
        severity: "warning",
        field: "bullets",
        index,
        message: `Bullet ${index + 1} is ${n} characters; keep it under ${L.bulletMaxChars} (check your category guide).`,
      });
    }
  });
  const total = filled.reduce((sum, b) => sum + b.length, 0);
  if (total > L.bulletsTotalMaxChars) {
    out.push({
      rule: "bullets.total",
      severity: "warning",
      field: "bullets",
      message: `Bullets total ${total} characters; keep them under ${L.bulletsTotalMaxChars}.`,
    });
  }
}

function lintSearchTerms(terms: string, title: string, brand: string | undefined, L: typeof LIMITS, out: Finding[]) {
  const bytes = byteLength(terms.trim());
  if (bytes > L.searchTermsMaxBytes) {
    out.push({
      rule: "searchTerms.bytes",
      severity: "error",
      field: "searchTerms",
      message: `Search terms are ${bytes} bytes; over ${L.searchTermsMaxBytes} and none of them are indexed.`,
    });
  }
  if (/[,;]/.test(terms)) {
    out.push({
      rule: "searchTerms.punctuation",
      severity: "info",
      field: "searchTerms",
      message: "Separate search terms with spaces; commas and semicolons waste bytes.",
    });
  }
  const known = new Set([...words(title), ...words(brand ?? "")]);
  const redundant = [...new Set(words(terms).filter((w) => known.has(w) && !REPEAT_EXEMPT.has(w)))];
  if (redundant.length) {
    out.push({
      rule: "searchTerms.redundant",
      severity: "warning",
      field: "searchTerms",
      message: `Already in the title or brand, so wasted bytes: ${redundant.slice(0, 8).join(", ")}${redundant.length > 8 ? ", …" : ""}.`,
      match: redundant.join(" "),
    });
  }
}

function lintPhrases(draft: ListingDraft, out: Finding[]) {
  const texts: Array<{ field: Field; index?: number; text: string }> = [
    { field: "title", text: draft.title },
    ...draft.bullets.map((text, index) => ({ field: "bullets" as const, index, text })),
    { field: "description", text: draft.description },
    { field: "searchTerms", text: draft.searchTerms },
  ];
  for (const rule of PHRASES) {
    for (const t of texts) {
      if (rule.fields && !rule.fields.includes(t.field as never)) continue;
      const m = t.text.match(rule.pattern);
      if (!m) continue;
      out.push({
        rule: rule.id,
        severity: rule.severity,
        field: t.field,
        index: t.index,
        message: rule.message,
        match: m[0],
      });
    }
  }
}

const severityOrder = { error: 0, warning: 1, info: 2 } as const;

/** Check a listing against Amazon's listing rules. Pure and deterministic. */
export function lintDraft(draft: ListingDraft, options: LintOptions = {}): Finding[] {
  const L = { ...LIMITS, ...options.limits };
  const out: Finding[] = [];
  lintTitle(draft.title, options.brand, L, out);
  lintBullets(draft.bullets, L, out);
  if (!draft.description.trim()) {
    out.push({ rule: "field.empty", severity: "error", field: "description", message: "Description is empty." });
  } else if (draft.description.length > L.descriptionMaxChars) {
    out.push({
      rule: "description.length",
      severity: "error",
      field: "description",
      message: `Description is ${draft.description.length} characters; the limit is ${L.descriptionMaxChars}.`,
    });
  }
  lintSearchTerms(draft.searchTerms, draft.title, options.brand, L, out);
  lintPhrases(draft, out);
  return out.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}

export function summarize(findings: Finding[]) {
  return {
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warning").length,
    infos: findings.filter((f) => f.severity === "info").length,
  };
}

/**
 * Mechanical fixes that never change meaning: drop title-forbidden characters,
 * normalise search terms (spaces only, no duplicates, nothing already in the
 * title or brand) and cut them to the byte limit on a word boundary.
 */
export function autofix(draft: ListingDraft, options: LintOptions = {}): ListingDraft {
  const L = { ...LIMITS, ...options.limits };
  const brand = options.brand?.trim() ?? "";

  let title = draft.title;
  // Remove forbidden characters outside the brand name.
  const brandRe = brand ? new RegExp(escapeRegExp(brand), "gi") : null;
  const pieces = brandRe ? title.split(brandRe) : [title];
  const brands = brandRe ? title.match(brandRe) ?? [] : [];
  const cleaned = pieces.map((p) =>
    TITLE_FORBIDDEN_CHARS.reduce((acc, c) => acc.split(c).join(c === "_" ? " " : ""), p)
  );
  title = cleaned.reduce((acc, p, i) => acc + p + (brands[i] ?? ""), "").replace(/\s{2,}/g, " ").trim();

  const known = new Set([...words(title), ...words(brand)]);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const w of words(draft.searchTerms.replace(/[,;]/g, " "))) {
    if (known.has(w) || seen.has(w)) continue;
    seen.add(w);
    kept.push(w);
  }
  let searchTerms = "";
  for (const w of kept) {
    const next = searchTerms ? `${searchTerms} ${w}` : w;
    if (byteLength(next) > L.searchTermsMaxBytes) break;
    searchTerms = next;
  }

  return {
    ...draft,
    title,
    bullets: draft.bullets.map((b) => b.trim()).filter(Boolean),
    description: draft.description.trim(),
    searchTerms,
  };
}
