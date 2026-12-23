// Shared types. Everything in src/lib is framework-free so it runs in route
// handlers, in the browser (the linter) and in plain Node (tests, eval).

/** What the seller tells us about the product family. */
export type Brief = {
  productName: string;
  brand: string;
  category: string;
  features: string[];
  targetAudience?: string;
  tone?: string;
  differentiators?: string[];
};

/** One Amazon listing: the master for a product family, or a per-SKU variant. */
export type ListingDraft = {
  title: string;
  bullets: string[];
  description: string;
  /** Backend "generic keywords" field: space separated, never shown to shoppers. */
  searchTerms: string;
  imageGuidance: string[];
};

export type Severity = "error" | "warning" | "info";

export type Field = "title" | "bullets" | "description" | "searchTerms" | "imageGuidance";

export type Finding = {
  rule: string;
  severity: Severity;
  field: Field;
  /** Bullet index when field is "bullets". */
  index?: number;
  message: string;
  /** The offending text, when there is one. */
  match?: string;
};

export type ProviderName = "ollama" | "fake";

export type ProviderStatus = {
  provider: ProviderName | null;
  model: string | null;
  host?: string;
  state: "ready" | "unreachable" | "model-missing" | "refused" | "error" | "misconfigured";
  /** What is wrong and how to fix it, when state is not "ready". */
  message?: string;
};

export type GenerationMeta = {
  /** A plain string: drafts saved by earlier versions name providers that no longer exist. */
  provider: string;
  model: string;
  /** Lint-guided repair passes that ran after the first draft. */
  repairs: number;
  inputTokens?: number;
  outputTokens?: number;
};

export type Project = {
  id: string;
  name: string;
  brand: string;
  category: string;
  createdAt: string;
  updatedAt: string;
};

export type MasterRecord = {
  id: number;
  projectId: string;
  brief: Brief;
  draft: ListingDraft;
  meta: GenerationMeta;
  /** "generated" or "edited" (saved by hand after generation). */
  origin: "generated" | "edited";
  createdAt: string;
};

export type Sku = {
  sku: string;
  /** Variant attributes in column order, e.g. { Color: "Blue", Size: "1 L" }. */
  attributes: Record<string, string>;
};

export type Variant = {
  sku: string;
  attributes: Record<string, string>;
  draft: ListingDraft;
  findings: Finding[];
};
