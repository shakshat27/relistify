import { composeVariants } from "./catalog";
import type { Store } from "./db";
import { ValidationError } from "./draft";
import { lintDraft, summarize } from "./lint";
import type { Finding, MasterRecord, Project, Sku, Variant } from "./types";

export type ProjectView = {
  project: Project;
  master: MasterRecord | null;
  findings: Finding[];
  skus: Sku[];
  variants: Variant[];
  totals: { skus: number; clean: number; withErrors: number; withWarnings: number };
};

export function projectView(store: Store, id: string): ProjectView | null {
  const project = store.getProject(id);
  if (!project) return null;
  const master = store.currentMaster(id);
  const skus = store.listSkus(id);
  const findings = master ? lintDraft(master.draft, { brand: project.brand }) : [];
  const variants = master ? composeVariants(master.draft, skus, project.brand) : [];
  const counts = variants.map((v) => summarize(v.findings));
  return {
    project,
    master,
    findings,
    skus,
    variants,
    totals: {
      skus: skus.length,
      clean: counts.filter((c) => c.errors === 0 && c.warnings === 0).length,
      withErrors: counts.filter((c) => c.errors > 0).length,
      withWarnings: counts.filter((c) => c.errors === 0 && c.warnings > 0).length,
    },
  };
}

export function parseProjectInput(body: Record<string, unknown>, partial = false) {
  const out: { name?: string; brand?: string; category?: string } = {};
  for (const key of ["name", "brand", "category"] as const) {
    const v = body[key];
    if (v === undefined && partial) continue;
    if (typeof v !== "string" || !v.trim()) throw new ValidationError(`${key} is required`);
    if (v.length > 120) throw new ValidationError(`${key} is longer than 120 characters`);
    out[key] = v.trim();
  }
  return out;
}
