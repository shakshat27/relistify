import { autofix, lintDraft, summarize } from "./lint";
import { CancelledError, ProviderError, repairFields, type ListingProvider } from "./providers";
import type { Brief, Finding, GenerationMeta, ListingDraft } from "./types";

export type PipelineResult = {
  draft: ListingDraft;
  findings: Finding[];
  meta: GenerationMeta;
  /** Findings on the first draft, before mechanical fixes and repair. */
  initialFindings: Finding[];
  /** Why the repair pass failed, if it did. The first draft is kept. */
  repairError?: string;
};

export type Stage = "writing" | "repairing";

export type PipelineOptions = { signal?: AbortSignal; onStage?: (stage: Stage) => void };

/** Fewer errors wins; with equal errors, fewer warnings. */
function better(a: Finding[], b: Finding[]) {
  const [x, y] = [summarize(a), summarize(b)];
  return x.errors !== y.errors ? x.errors < y.errors : x.warnings < y.warnings;
}

/**
 * Takes from `fixed` only what improves the listing, one field at a time, so a
 * repair that mends the title can't also spoil the description. Within the
 * bullets, only the flagged ones are replaced when the count still matches.
 */
function mergeRepair(draft: ListingDraft, fixed: ListingDraft, findings: Finding[], brand: string): ListingDraft {
  let merged = draft;
  for (const field of repairFields(findings)) {
    const patch: Partial<ListingDraft> = { [field]: fixed[field] };
    const onBullets = findings.filter((f) => f.field === "bullets" && f.severity !== "info");
    if (field === "bullets" && fixed.bullets.length === draft.bullets.length && onBullets.every((f) => f.index != null)) {
      const flagged = new Set(onBullets.map((f) => f.index));
      patch.bullets = draft.bullets.map((b, i) => (flagged.has(i) ? fixed.bullets[i] : b));
    }
    const candidate = autofix({ ...merged, ...patch }, { brand });
    if (better(lintDraft(candidate, { brand }), lintDraft(merged, { brand }))) merged = candidate;
  }
  return merged;
}

/**
 * generate -> mechanical autofix -> lint -> (if errors remain) one repair call
 * -> autofix -> lint. Whatever is left is returned for a human to see; the
 * pipeline never hides a failing draft or swaps in placeholder text.
 */
export async function generateMaster(
  provider: ListingProvider,
  brief: Brief,
  { signal, onStage }: PipelineOptions = {}
): Promise<PipelineResult> {
  const lintOpts = { brand: brief.brand };
  onStage?.("writing");
  const first = await provider.generate(brief, signal);
  let inputTokens = first.inputTokens ?? 0;
  let outputTokens = first.outputTokens ?? 0;
  const initialFindings = lintDraft(first.draft, lintOpts);

  let draft = autofix(first.draft, lintOpts);
  let findings = lintDraft(draft, lintOpts);
  let repairs = 0;
  let repairError: string | undefined;

  if (summarize(findings).errors > 0) {
    onStage?.("repairing");
    try {
      const fixed = await provider.repair(brief, draft, findings, signal);
      repairs = 1;
      inputTokens += fixed.inputTokens ?? 0;
      outputTokens += fixed.outputTokens ?? 0;
      draft = mergeRepair(draft, fixed.draft, findings, brief.brand);
      findings = lintDraft(draft, lintOpts);
    } catch (error) {
      // The first draft may have taken minutes; a failed repair must not lose it.
      if (error instanceof CancelledError || !(error instanceof ProviderError)) throw error;
      repairError = error.message;
    }
  }

  return {
    draft,
    findings,
    initialFindings,
    repairError,
    meta: {
      provider: provider.name,
      model: provider.model,
      repairs,
      inputTokens: inputTokens || undefined,
      outputTokens: outputTokens || undefined,
    },
  };
}
