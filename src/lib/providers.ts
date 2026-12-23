import { DRAFT_JSON_SCHEMA, parseDraft, ValidationError } from "./draft";
import { LIMITS } from "./lint/rules";
import { OllamaClient, parseOllamaHost, ProviderError } from "./ollama";
import type { Brief, Field, Finding, ListingDraft, ProviderName, ProviderStatus } from "./types";

export { CancelledError, ProviderError } from "./ollama";

export type ProviderResult = {
  draft: ListingDraft;
  inputTokens?: number;
  outputTokens?: number;
};

export interface ListingProvider {
  name: ProviderName;
  model: string;
  generate(brief: Brief, signal?: AbortSignal): Promise<ProviderResult>;
  /** Rewrite the fields that have findings; the others come back unchanged. */
  repair(brief: Brief, draft: ListingDraft, findings: Finding[], signal?: AbortSignal): Promise<ProviderResult>;
  /** Whether a generation could run now. Never loads a model. */
  status(): Promise<ProviderStatus>;
}

// ---------------------------------------------------------------- prompts
//
// Written for small local models: short, one instruction per line, a number on
// every limit, and a repair that only asks for the fields that are wrong.

const SYSTEM = "You write factual Amazon product listings. You reply with one JSON object and nothing else.";

const FIELD_RULES: Record<Field, string> = {
  title: `title: string. Start with the brand. Aim for 60 to ${LIMITS.titleRecommendedChars} characters, never over ${LIMITS.titleMaxChars}. No ! $ ? _ { } ^ and no ALL-CAPS words. Use each word at most twice. Leave out colour, size and pack count.`,
  bullets: `bullets: array of exactly ${LIMITS.bulletCount} strings. Each is one sentence of 80 to 180 characters about one feature.`,
  description: "description: string. Plain text, 3 to 5 sentences, under 1000 characters. No HTML or Markdown.",
  searchTerms: "searchTerms: string. 10 to 20 lowercase words a shopper might type, separated by spaces. No commas, no brand names, no words from the title.",
  imageGuidance: "imageGuidance: array of 3 to 7 strings, one short photo idea each, main image first.",
};
const FIELDS = Object.keys(FIELD_RULES) as Field[];

const CLAIM_RULES = `Never write any of these, even if the seller's notes contain them (leave that note out):
- health or medical claims, FDA approval, antibacterial or germ-killing claims
- "eco-friendly", "non-toxic" or similar claims
- prices, discounts, shipping, "best seller", "#1", guarantees
- web addresses, email addresses, phone numbers
Use only facts from the notes. Do not invent materials, sizes, certifications or test results.`;

const describeFields = (fields: Field[]) =>
  `Reply with a JSON object with ${fields.length === 1 ? "this key" : "these keys"}:\n${fields.map((f) => `- ${FIELD_RULES[f]}`).join("\n")}`;

function sellerNotes(brief: Brief) {
  const lines = [`Product: ${brief.productName}`, `Brand: ${brief.brand}`, `Category: ${brief.category}`];
  if (brief.targetAudience) lines.push(`For: ${brief.targetAudience}`);
  lines.push("Features:", ...brief.features.map((f) => `- ${f}`));
  if (brief.differentiators?.length) lines.push("What sets it apart:", ...brief.differentiators.map((d) => `- ${d}`));
  return lines.join("\n");
}

export function generatePrompt(brief: Brief) {
  return `Write an Amazon listing from the seller's notes.

Seller's notes
${sellerNotes(brief)}

Tone: ${brief.tone ?? "clear and confident"}

${describeFields(FIELDS)}

${CLAIM_RULES}`;
}

/** Fields the repair pass rewrites: those with an error or a warning. */
export const repairFields = (findings: Finding[]) =>
  FIELDS.filter((field) => findings.some((f) => f.field === field && f.severity !== "info"));

/** One instruction per finding, with the exact text to remove where there is one. */
function repairStep(f: Finding, draft: ListingDraft) {
  const place = f.field === "bullets" && f.index != null ? `bullets, item ${f.index + 1}` : f.field;
  if (f.rule === "title.length") {
    const over = draft.title.trim().length - LIMITS.titleRecommendedChars;
    return `${place}: too long. Cut at least ${over} characters; keep the brand and product name.`;
  }
  if (f.rule === "bullets.length") return `${place}: too long. Rewrite it in under 180 characters.`;
  if (/^(claim|promo|content)\./.test(f.rule) && f.match) {
    return `${place}: remove the claim "${f.match}" and anything that means the same. ${f.message}`;
  }
  return `${place}: ${f.message}`;
}

export function repairPrompt(brief: Brief, draft: ListingDraft, findings: Finding[]) {
  const fields = repairFields(findings);
  const current = Object.fromEntries(fields.map((f) => [f, draft[f]]));
  return `Part of this Amazon listing breaks the rules. Correct it.

Seller's notes
${sellerNotes(brief)}

Current text
${JSON.stringify(current, null, 1)}

Problems to fix
${findings.filter((f) => f.severity !== "info").map((f, i) => `${i + 1}. ${repairStep(f, draft)}`).join("\n")}

Change only what the problems need and copy the rest word for word.

${describeFields(fields)}

${CLAIM_RULES}`;
}

// ---------------------------------------------------------------- Ollama

/** 3.3 GB, so it fits an 8 GB GPU with an 8K context and room for the desktop. */
export const DEFAULT_MODEL = "qwen3.5:4b";

/** Removes list markers and Markdown bold, which small models add out of habit. */
const plain = (text: string) =>
  text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^\s*(?:[-*\u2022]|\d\.)\s+/, "").trim();

const plainDraft = (draft: ListingDraft): ListingDraft => ({
  title: plain(draft.title),
  bullets: draft.bullets.map(plain),
  description: draft.description.replace(/\*\*(.+?)\*\*/g, "$1").trim(),
  searchTerms: draft.searchTerms.trim(),
  imageGuidance: draft.imageGuidance.map(plain).filter(Boolean),
});

export class OllamaProvider implements ListingProvider {
  readonly name = "ollama" as const;
  readonly model: string;

  constructor(private client: OllamaClient) {
    this.model = client.settings.model;
  }

  private async write(prompt: string, fields: Field[], base: ListingDraft | null, signal?: AbortSignal): Promise<ProviderResult> {
    const { properties } = DRAFT_JSON_SCHEMA;
    const schema = {
      ...DRAFT_JSON_SCHEMA,
      properties: Object.fromEntries(fields.map((f) => [f, properties[f]])),
      required: fields,
    };
    const reply = await this.client.chatJson(
      SYSTEM,
      prompt,
      schema,
      (value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new ValidationError("the reply is not a JSON object");
        const v = value as Record<string, unknown>;
        for (const f of fields) if (v[f] == null) throw new ValidationError(`"${f}" is missing`);
        const fresh = Object.fromEntries(fields.map((f) => [f, v[f]]));
        const draft = plainDraft(parseDraft({ ...base, ...fresh }));
        return base ? { ...base, ...Object.fromEntries(fields.map((f) => [f, draft[f]])) } : draft;
      },
      signal
    );
    return { draft: reply.value, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens };
  }

  generate(brief: Brief, signal?: AbortSignal) {
    return this.write(generatePrompt(brief), FIELDS, null, signal);
  }

  async repair(brief: Brief, draft: ListingDraft, findings: Finding[], signal?: AbortSignal) {
    const fields = repairFields(findings);
    if (!fields.length) return { draft };
    return this.write(repairPrompt(brief, draft, findings), fields, draft, signal);
  }

  async status(): Promise<ProviderStatus> {
    const check = await this.client.check();
    return { provider: this.name, model: this.model, host: this.client.settings.host, ...check };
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

  async status(): Promise<ProviderStatus> {
    return { provider: this.name, model: this.model, state: "ready" };
  }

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

function intSetting(env: Env, key: string, fallback: number, min: number, max: number) {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ProviderError(`${key} must be a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return n;
}

type Env = Record<string, string | undefined>;

/** The provider comes from server settings only; requests can't choose one. */
export function providerFromEnv(env: Env = process.env, fetchImpl?: typeof fetch): ListingProvider {
  const choice = (env.RELISTIFY_PROVIDER?.trim() || "ollama").toLowerCase();
  if (choice === "fake") return new FakeProvider();
  if (choice !== "ollama") {
    throw new ProviderError(`RELISTIFY_PROVIDER is "${choice}", which is not supported. Set it to "ollama" or "fake", or remove it to use Ollama.`);
  }
  return new OllamaProvider(
    new OllamaClient(
      {
        host: parseOllamaHost(env.OLLAMA_HOST),
        model: env.RELISTIFY_MODEL?.trim() || DEFAULT_MODEL,
        numCtx: intSetting(env, "RELISTIFY_NUM_CTX", 8192, 4096, 1_048_576),
        // Per model call. AbortSignal.timeout takes at most 2^31 - 1 ms.
        timeoutMs: intSetting(env, "RELISTIFY_TIMEOUT_MS", 900_000, 1_000, 2_147_483_647),
        allowCloud: /^(1|true|yes)$/i.test(env.RELISTIFY_ALLOW_CLOUD?.trim() ?? ""),
      },
      fetchImpl
    )
  );
}

/** For the status route: a settings mistake is a status, not an exception. */
export async function providerStatus(env?: Env, fetchImpl?: typeof fetch): Promise<ProviderStatus> {
  try {
    return await providerFromEnv(env, fetchImpl).status();
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { provider: null, model: null, state: "misconfigured", message: error.message };
  }
}
