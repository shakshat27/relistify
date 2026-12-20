import type { GenerateRequest, ListingDraft } from "./types";

const GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/models";

type GenerateOptions = {
  allowMock?: boolean;
  model?: string;
};

const defaultDraft: ListingDraft = {
  title: "Premium listing draft",
  bullets: [
    "Optimized hero title for Amazon SEO",
    "Proof-driven value proposition",
    "Benefits-first bullet sequencing",
    "Compliance-ready copy structure",
    "Studio-ready module layout",
  ],
  description:
    "This draft provides a clean structure for a premium Amazon listing, including SEO-forward copy, modular content, and clear merchandising guidance.",
  imageGuidance: [
    "Hero shot with product at 15 degree tilt",
    "Exploded view highlighting materials",
    "Lifestyle scene showing scale",
    "Feature callouts with iconography",
  ],
  modules: [
    { title: "Hero module", body: "Focus on the primary value promise." },
    { title: "Feature grid", body: "Translate features into benefits." },
    { title: "Comparison chart", body: "Position against top competitors." },
  ],
};

function buildPrompt(request: GenerateRequest) {
  const features = request.features.map((feature) => `- ${feature}`).join("\n");
  const differentiators = request.differentiators?.length
    ? request.differentiators.map((item) => `- ${item}`).join("\n")
    : "- Not provided";

  return `You are an expert Amazon listing strategist and designer.\n\nReturn JSON only. Do not wrap in markdown.\n\nCreate a premium Amazon listing draft for:\nProduct: ${request.productName}\nCategory: ${request.category}\nTarget audience: ${request.targetAudience ?? "Not specified"}\nTone: ${request.tone ?? "Premium, confident"}\nPrice position: ${request.pricePosition ?? "Mid-premium"}\n\nKey features:\n${features}\n\nDifferentiators:\n${differentiators}\n\nJSON schema:\n{\n  "title": string,\n  "bullets": string[5],\n  "description": string,\n  "imageGuidance": string[4],\n  "modules": [{ "title": string, "body": string }]\n}\n\nEnsure the output is detailed, production-ready, and avoids banned Amazon claims.`;
}

function parseJsonFromText(text: string) {
  const trimmed = text.trim();
  const withoutFences = trimmed.replace(/```(?:json)?/g, "");
  const start = withoutFences.indexOf("{");
  const end = withoutFences.lastIndexOf("}");
  if (start === -1 || end === -1) {
    return null;
  }
  const jsonText = withoutFences.slice(start, end + 1);
  try {
    return JSON.parse(jsonText) as ListingDraft;
  } catch {
    return null;
  }
}

function normalizeDraft(data: ListingDraft | null, fallback: ListingDraft) {
  if (!data) {
    return fallback;
  }
  return {
    title: data.title || fallback.title,
    bullets: Array.isArray(data.bullets) && data.bullets.length
      ? data.bullets
      : fallback.bullets,
    description: data.description || fallback.description,
    imageGuidance:
      Array.isArray(data.imageGuidance) && data.imageGuidance.length
        ? data.imageGuidance
        : fallback.imageGuidance,
    modules: Array.isArray(data.modules) && data.modules.length
      ? data.modules.map((module) => ({
          title: module.title || "Module",
          body: module.body || "",
        }))
      : fallback.modules,
  };
}

function createMockDraft(request: GenerateRequest): ListingDraft {
  return {
    ...defaultDraft,
    title: `${request.productName}: Premium ${request.category} listing`,
    bullets: [
      `Signature benefit: ${request.features[0] ?? "Premium craftsmanship"}.`,
      `Designed for ${request.targetAudience ?? "everyday customers"}.`,
      `Balanced ${request.tone ?? "premium"} tone with clear value cues.`,
      `Highlights ${request.features[1] ?? "key feature"} and ${
        request.features[2] ?? "supporting detail"
      }.`,
      `Ready for a ${request.pricePosition ?? "mid-premium"} positioning strategy.`,
    ],
    description: `A complete Amazon-ready draft for ${request.productName} featuring ${
      request.features.length
        ? request.features.join(", ")
        : "clear differentiation"
    }. Built to reflect a ${request.tone ?? "premium"} brand voice and scale across SKUs.`,
  };
}

export async function generateListingDraft(
  request: GenerateRequest,
  options: GenerateOptions = {}
): Promise<ListingDraft> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = options.model ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

  if (!apiKey) {
    if (options.allowMock) {
      return createMockDraft(request);
    }
    throw new Error("Missing GEMINI_API_KEY");
  }

  const prompt = buildPrompt(request);
  const response = await fetch(`${GEMINI_BASE_URL}/${model}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 900,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error: ${response.status} ${errorText}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("") ?? "";

  const parsed = parseJsonFromText(text);
  return normalizeDraft(parsed, createMockDraft(request));
}
