import { autofix, lintDraft } from "./lint";
import type { ListingProvider } from "./providers";
import type { Brief, Finding, GenerationMeta, ListingDraft } from "./types";

export const MAX_REPAIRS = 1;

export type PipelineResult = {
  draft: ListingDraft;
  findings: Finding[];
  meta: GenerationMeta;
  /** Findings on the first draft, before mechanical fixes and repair. */
  initialFindings: Finding[];
};

/**
 * generate -> mechanical autofix -> lint -> (if errors remain) one repair call
 * -> autofix -> lint. Whatever is left is returned for a human to see; the
 * pipeline never hides a failing draft or swaps in placeholder text.
 */
export async function generateMaster(
  provider: ListingProvider,
  brief: Brief,
  maxRepairs = MAX_REPAIRS
): Promise<PipelineResult> {
  const lintOpts = { brand: brief.brand };
  const first = await provider.generate(brief);
  let inputTokens = first.inputTokens ?? 0;
  let outputTokens = first.outputTokens ?? 0;
  const initialFindings = lintDraft(first.draft, lintOpts);

  let draft = autofix(first.draft, lintOpts);
  let findings = lintDraft(draft, lintOpts);
  let repairs = 0;

  while (repairs < maxRepairs && findings.some((f) => f.severity === "error")) {
    const fixed = await provider.repair(brief, draft, findings.filter((f) => f.severity !== "info"));
    repairs++;
    inputTokens += fixed.inputTokens ?? 0;
    outputTokens += fixed.outputTokens ?? 0;
    const candidate = autofix(fixed.draft, lintOpts);
    const candidateFindings = lintDraft(candidate, lintOpts);
    // Keep the repair only if it actually reduced errors.
    const errors = (fs: Finding[]) => fs.filter((f) => f.severity === "error").length;
    if (errors(candidateFindings) <= errors(findings)) {
      draft = candidate;
      findings = candidateFindings;
    }
  }

  return {
    draft,
    findings,
    initialFindings,
    meta: {
      provider: provider.name,
      model: provider.model,
      repairs,
      inputTokens: inputTokens || undefined,
      outputTokens: outputTokens || undefined,
    },
  };
}
