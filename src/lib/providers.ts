import { DRAFT_JSON_SCHEMA, parseDraft, ValidationError } from "./draft";
import { LIMITS } from "./lint/rules";
import type { Brief, Finding, ListingDraft, ProviderName } from "./types";

export type ProviderResult = {
  draft: ListingDraft;
  inputTokens?: number;
  outputTokens?: number;
};

export interface ListingProvider {
  name: ProviderName;
  model: string;
  generate(brief: Brief): Promise<ProviderResult>;
  /** Rewrite a draft so the listed findings go away, keeping everything else. */
  repair(brief: Brief, draft: ListingDraft, findings: Finding[]): Promise<ProviderResult>;
}

export class ProviderError extends Error {}

// ---------------------------------------------------------------- prompts

const RULES_TEXT = `Amazon rules the listing must follow:
- Title: brand first, at most ${LIMITS.titleMaxChars} characters (aim for under ${LIMITS.titleRecommendedChars}), none of ! $ ? _ { } ^ ¬ ¦, no word more than twice, no ALL-CAPS words.
- Exactly ${LIMITS.bulletCount} bullets, each under ${LIMITS.bulletMaxChars} characters, benefit first, facts not hype.
- Description: plain text, under ${LIMITS.descriptionMaxChars} characters.
- Search terms: lowercase, space separated, no commas, no words already in the title or brand, no competitor brands, under ${LIMITS.searchTermsMaxBytes} bytes.
- Never: health or disease claims, FDA claims, antibacterial or germ-killing claims, eco claims without a named certification, prices, discounts, shipping, "best seller" or ranking claims, guarantees, URLs or contact details.
- Use only facts given in the brief. Do not invent certifications, test results, materials or dimensions.`;

export function generatePrompt(brief: Brief) {
  const list = (items?: string[]) => (items?.length ? items.map((i) => `- ${i}`).join("\n") : "- (none given)");
  return `Write an Amazon listing for this product family.

Product: ${brief.productName}
Brand: ${brief.brand}
Category: ${brief.category}
Target audience: ${brief.targetAudience ?? "(not given)"}
Tone: ${brief.tone ?? "clear and confident"}

Key features:
${list(brief.features)}

Differentiators:
${list(brief.differentiators)}

The title must not include colour, size or other variant attributes; those are added per SKU.

${RULES_TEXT}`;
}

export function repairPrompt(brief: Brief, draft: ListingDraft, findings: Finding[]) {
  const issues = findings
    .map((f) => `- [${f.rule}] ${f.field}${f.index != null ? ` #${f.index + 1}` : ""}: ${f.message}${f.match ? ` (found: "${f.match}")` : ""}`)
    .join("\n");
  return `This Amazon listing for "${brief.productName}" by ${brief.brand} breaks some listing rules.
Fix every issue below. Change only what is needed; keep all other wording.

Issues:
${issues}

Current listing (JSON):
${JSON.stringify(draft, null, 2)}

${RULES_TEXT}`;
}

// ---------------------------------------------------------------- Gemini

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** Cheapest stable model that supports thinkingLevel and JSON schema output (Dec 2026). */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

type GeminiResponse = {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

export class GeminiProvider implements ListingProvider {
  readonly name = "gemini" as const;

  constructor(
    private apiKey: string,
    readonly model: string = DEFAULT_GEMINI_MODEL,
    private fetchImpl: typeof fetch = fetch,
    private timeoutMs = 60_000
  ) {
    // The model comes from server config only (never a request), but it still
    // lands in a URL path, so keep it to a plain model id.
    if (!/^[a-z0-9][a-z0-9.-]{1,60}$/.test(model)) {
      throw new ProviderError(`Invalid Gemini model id "${model}"`);
    }
  }

  /** The request body; exported through the class for tests. */
  body(prompt: string) {
    return {
      systemInstruction: {
        parts: [{ text: "You are an Amazon listing specialist. You write compliant, factual listings." }],
      },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.4,
        // Thinking tokens count against this cap, so leave plenty of room.
        maxOutputTokens: 8192,
        // Gemini 2.5 models take a token budget; Gemini 3 and 4 take a level.
        thinkingConfig: this.model.startsWith("gemini-2.5") ? { thinkingBudget: 1024 } : { thinkingLevel: "low" },
        responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: DRAFT_JSON_SCHEMA } },
      },
    };
  }

  private async call(prompt: string): Promise<ProviderResult> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${GEMINI_BASE}/${encodeURIComponent(this.model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(this.body(prompt)),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ProviderError(`Gemini request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      // Error bodies can be long; never echo request headers (the key) back.
      const text = (await response.text()).slice(0, 500);
      throw new ProviderError(`Gemini API error ${response.status}: ${text}`);
    }
    const data = (await response.json()) as GeminiResponse;
    if (data.promptFeedback?.blockReason) {
      throw new ProviderError(`Gemini blocked the prompt: ${data.promptFeedback.blockReason}`);
    }
    const candidate = data.candidates?.[0];
    if (!candidate) throw new ProviderError("Gemini returned no candidates");
    if (candidate.finishReason && candidate.finishReason !== "STOP") {
      throw new ProviderError(`Gemini stopped early (${candidate.finishReason}); no draft was saved`);
    }
    const text = (candidate.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ProviderError("Gemini returned text that is not valid JSON");
    }
    let draft: ListingDraft;
    try {
      draft = parseDraft(json);
    } catch (error) {
      throw new ProviderError(`Gemini returned a malformed draft: ${(error as ValidationError).message}`);
    }
    const usage = data.usageMetadata ?? {};
    return {
      draft,
      inputTokens: usage.promptTokenCount,
      outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0) || undefined,
    };
  }

  generate(brief: Brief) {
    return this.call(generatePrompt(brief));
  }

  repair(brief: Brief, draft: ListingDraft, findings: Finding[]) {
    return this.call(repairPrompt(brief, draft, findings));
  }
}

// ---------------------------------------------------------------- offline fake

const sentence = (text: string) => {
  const t = text.trim().replace(/[.\s]+$/, "");
  return t ? t[0].toUpperCase() + t.slice(1) + "." : "";
};

/**
 * Deterministic provider for demos, tests and the eval. It writes a plain
 * listing from the brief and, like a real model, repeats the seller's own
 * claims verbatim, so the linter and the repair pass have real work to do.
 * Its repair drops the bullets and sentences that carry flagged phrases.
 */
export class FakeProvider implements ListingProvider {
  readonly name = "fake" as const;
  readonly model = "fake-1";

  async generate(brief: Brief): Promise<ProviderResult> {
    const f = brief.features;
    const lead = f.slice(0, 2).join(", ");
    const title = `${brief.brand} ${brief.productName}${lead ? ` - ${lead}` : ""}`;
    const extras = [...(brief.differentiators ?? []), ...f.slice(2)];
    const bullets = [
      ...f.slice(0, 3).map((x) => `${sentence(x).replace(/\.$/, "")}: built for ${brief.targetAudience ?? "everyday use"}.`),
      ...extras.slice(0, 2).map(sentence),
    ];
    while (bullets.length < LIMITS.bulletCount) {
      bullets.push(
        bullets.length === 3
          ? `Made by ${brief.brand} for ${brief.category.toLowerCase()} buyers who value clear specs.`
          : `What's included: ${brief.productName}.`
      );
    }
    const titleWords = new Set(title.toLowerCase().split(/\W+/));
    const terms = [...new Set(
      [brief.category, brief.targetAudience ?? "", ...f].join(" ").toLowerCase().split(/[^\p{L}\p{N}]+/u)
    )].filter((w) => w.length > 2 && !titleWords.has(w));
    return {
      draft: {
        title,
        bullets: bullets.slice(0, LIMITS.bulletCount),
        description: `${brief.productName} from ${brief.brand}. ${f.map(sentence).join(" ")} ${(brief.differentiators ?? []).map(sentence).join(" ")}`.trim(),
        searchTerms: terms.join(" "),
        imageGuidance: [
          `Main image: ${brief.productName} on pure white, product fills 85% of the frame`,
          `Infographic: ${f.slice(0, 3).join(" / ")}`,
          `Lifestyle: in use by ${brief.targetAudience ?? "a customer"}`,
          "Scale shot with dimensions",
        ],
      },
    };
  }

  async repair(brief: Brief, draft: ListingDraft, findings: Finding[]): Promise<ProviderResult> {
    const flagged = (field: Finding["field"], text: string, index?: number) =>
      findings.some((f) => f.field === field && f.match && (index == null || f.index === index) && text.includes(f.match));
    // Like an editor would: drop the sentence or bullet that carries the claim.
    const dropSentences = (field: Finding["field"], text: string) =>
      (text.match(/[^.!?]+[.!?]*/g) ?? [])
        .filter((s) => !flagged(field, s))
        .join("")
        .trim();
    let title = draft.title;
    for (const f of findings) if (f.field === "title" && f.match) title = title.split(f.match).join("");
    title = title.replace(/\s{2,}/g, " ").replace(/[\s,-]+$/, "").trim();
    if (title.length > LIMITS.titleMaxChars) title = title.slice(0, LIMITS.titleMaxChars).replace(/\s+\S*$/, "");
    const bullets = draft.bullets.filter((b, i) => !flagged("bullets", b, i));
    const fillers = [
      `Made by ${brief.brand} for ${brief.category.toLowerCase()} buyers who value clear specs.`,
      `What's included: ${brief.productName}.`,
      `Check the size chart in the images before ordering.`,
    ];
    for (const filler of fillers) if (bullets.length < LIMITS.bulletCount && !bullets.includes(filler)) bullets.push(filler);
    return {
      draft: {
        ...draft,
        title,
        bullets,
        description: dropSentences("description", draft.description),
        searchTerms: draft.searchTerms
          .split(/\s+/)
          .filter((w) => !findings.some((f) => f.field === "searchTerms" && f.match?.toLowerCase().split(/\s+/).includes(w.toLowerCase())))
          .join(" "),
      },
    };
  }
}

// ---------------------------------------------------------------- factory

export function providerFromEnv(env: Record<string, string | undefined> = process.env): ListingProvider {
  // Offline by default. A key on its own never turns on paid calls; Gemini is
  // used only when RELISTIFY_PROVIDER=gemini is set explicitly.
  const choice = (env.RELISTIFY_PROVIDER || "fake").toLowerCase();
  if (choice === "fake") return new FakeProvider();
  if (choice !== "gemini") throw new ProviderError(`RELISTIFY_PROVIDER must be "gemini" or "fake", got "${choice}"`);
  if (!env.GEMINI_API_KEY) throw new ProviderError("RELISTIFY_PROVIDER=gemini needs GEMINI_API_KEY");
  return new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
}
