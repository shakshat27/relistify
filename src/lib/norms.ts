// Typical sizes of real Amazon listings per product type, to compare a draft with.
// Built by scripts/norms.ts from Amazon Berkeley Objects (ABO), (c) Amazon.com, CC BY 4.0,
// https://amazon-berkeley-objects.s3.amazonaws.com/index.html. Only the numbers are kept, no listing text.
import data from "./norms.json";
import type { ListingDraft } from "./types";

export const METRICS = {
  titleChars: "Title length",
  bulletCount: "Bullet points",
  bulletChars: "Average bullet length",
  totalChars: "All bullets together",
} as const;
export type Metric = keyof typeof METRICS;
/** 10th, 50th and 90th percentile. */
export type Range = [number, number, number];
export type Norm = { type: string; listings: number } & Record<Metric, Range>;
export const ALL_TYPES = "All product types";
export const NORMS = data.types as unknown as Norm[];

export function measure(draft: Pick<ListingDraft, "title" | "bullets">): Record<Metric, number> {
  const bullets = draft.bullets.map((b) => b.trim()).filter(Boolean);
  const total = bullets.reduce((n, b) => n + b.length, 0);
  return {
    titleChars: draft.title.trim().length,
    bulletCount: bullets.length,
    bulletChars: bullets.length ? Math.round(total / bullets.length) : 0,
    totalChars: total,
  };
}

const stem = (w: string) => (w.length > 3 ? w.replace(/s$/, "") : w);
const tokens = (text: string) => new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).map(stem));

/** The product type whose name shares the most words with the seller's category, or null. Never a wild guess. */
export function guessType(category: string): string | null {
  const have = tokens(category);
  let best: string | null = null;
  let score = 0;
  for (const n of NORMS) {
    if (n.type === ALL_TYPES) continue;
    const name = [...tokens(n.type)];
    const share = name.filter((w) => have.has(w)).length / name.length;
    if (share > score) [best, score] = [n.type, share];
  }
  return score >= 0.5 ? best : null;
}

export function compare(draft: Pick<ListingDraft, "title" | "bullets">, type: string) {
  const norm = NORMS.find((n) => n.type === type);
  if (!norm) return null;
  const mine = measure(draft);
  return {
    listings: norm.listings,
    rows: (Object.keys(METRICS) as Metric[]).map((metric) => {
      const [low, mid, high] = norm[metric];
      const value = mine[metric];
      return { metric, label: METRICS[metric], value, low, mid, high, verdict: value < low ? "low" as const : value > high ? "high" as const : "typical" as const };
    }),
  };
}
