import type { Brief, ListingDraft } from "./types";

export class ValidationError extends Error {}

/**
 * JSON Schema sent to the model as `format`. Lengths are left to the prompt and
 * the linter: a grammar maxLength would chop text mid-word.
 */
export const DRAFT_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    bullets: {
      type: "array",
      items: { type: "string" },
      minItems: 5,
      maxItems: 5,
    },
    description: { type: "string" },
    searchTerms: {
      type: "string",
    },
    imageGuidance: {
      type: "array",
      items: { type: "string" },
      minItems: 3,
      maxItems: 7,
    },
  },
  required: ["title", "bullets", "description", "searchTerms", "imageGuidance"],
  additionalProperties: false,
} as const;

function str(value: unknown, field: string, max = 5000): string {
  if (typeof value !== "string") throw new ValidationError(`${field} must be a string`);
  if (value.length > max) throw new ValidationError(`${field} is longer than ${max} characters`);
  return value;
}

function strList(value: unknown, field: string, maxItems = 20, maxChars = 2000): string[] {
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be a list`);
  if (value.length > maxItems) throw new ValidationError(`${field} has more than ${maxItems} items`);
  return value.map((v, i) => str(v, `${field} line ${i + 1}`, maxChars));
}

/** Checks the shape only; content rules are the linter's job. */
export function parseDraft(value: unknown): ListingDraft {
  if (!value || typeof value !== "object") throw new ValidationError("draft must be an object");
  const v = value as Record<string, unknown>;
  return {
    title: str(v.title, "title", 1000),
    bullets: strList(v.bullets, "bullets", 10),
    description: str(v.description, "description", 10000),
    searchTerms: str(v.searchTerms ?? "", "searchTerms", 2000),
    imageGuidance: strList(v.imageGuidance ?? [], "imageGuidance", 12),
  };
}

export function parseBrief(value: unknown): Brief {
  if (!value || typeof value !== "object") throw new ValidationError("brief must be an object");
  const v = value as Record<string, unknown>;
  const required = (key: string) => {
    const s = str(v[key], key, 300).trim();
    if (!s) throw new ValidationError(`${key} is required`);
    return s;
  };
  const optional = (key: string) => (v[key] == null ? undefined : str(v[key], key, 300).trim() || undefined);
  const list = (key: string) =>
    v[key] == null ? [] : strList(v[key], key, 15, 500).map((s) => s.trim()).filter(Boolean);

  const features = list("features");
  if (!features.length) throw new ValidationError("features needs at least one entry");
  return {
    productName: required("productName"),
    brand: required("brand"),
    category: required("category"),
    features,
    targetAudience: optional("targetAudience"),
    tone: optional("tone"),
    differentiators: list("differentiators"),
  };
}
