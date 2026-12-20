import { describe, expect, it, vi } from "vitest";
import { parseBrief, ValidationError } from "../src/lib/draft";
import { generateMaster } from "../src/lib/pipeline";
import { FakeProvider, GeminiProvider, ProviderError, providerFromEnv } from "../src/lib/providers";
import { brief, cleanDraft } from "./fixtures";

// No test here touches the network: Gemini gets a stub fetch.
function stubFetch(...bodies: Array<{ status?: number; json?: unknown; text?: string }>) {
  const fn = vi.fn(async () => {
    const b = bodies.length > 1 ? bodies.shift()! : bodies[0];
    const status = b.status ?? 200;
    return new Response(b.text ?? JSON.stringify(b.json), { status });
  });
  return fn as unknown as typeof fetch & typeof fn;
}

const ok = (draft: unknown, extra: Record<string, unknown> = {}) => ({
  json: {
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(draft) }] }, ...extra }],
    usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 300, thoughtsTokenCount: 100 },
  },
});

describe("providerFromEnv", () => {
  it("is offline unless RELISTIFY_PROVIDER=gemini is set, even with a key present", () => {
    expect(providerFromEnv({}).name).toBe("fake");
    expect(providerFromEnv({ GEMINI_API_KEY: "k" }).name).toBe("fake");
    expect(providerFromEnv({ RELISTIFY_PROVIDER: "gemini", GEMINI_API_KEY: "k" }).name).toBe("gemini");
  });

  it("refuses gemini without a key and rejects odd model ids", () => {
    expect(() => providerFromEnv({ RELISTIFY_PROVIDER: "gemini" })).toThrow(ProviderError);
    expect(() =>
      providerFromEnv({ RELISTIFY_PROVIDER: "gemini", GEMINI_API_KEY: "k", GEMINI_MODEL: "../../evil?x=1" })
    ).toThrow(/Invalid Gemini model/);
  });
});

describe("GeminiProvider (stubbed fetch)", () => {
  it("sends a JSON-schema structured request with room for thinking", async () => {
    const fetchImpl = stubFetch(ok(cleanDraft));
    const p = new GeminiProvider("test-key", "gemini-3.5-flash-lite", fetchImpl);
    const result = await p.generate(brief);
    expect(result.draft.title).toBe(cleanDraft.title);
    expect(result.outputTokens).toBe(400);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/models\/gemini-3\.5-flash-lite:generateContent$/);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.responseFormat.text.mimeType).toBe("APPLICATION_JSON");
    expect(body.generationConfig.responseFormat.text.schema.required).toContain("searchTerms");
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(body.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(4096);
    expect(body.contents[0].parts[0].text).toContain("AuraSip");
  });

  it("uses a thinking budget for Gemini 2.5 models", () => {
    const p = new GeminiProvider("k", "gemini-2.5-flash-lite", stubFetch(ok(cleanDraft)));
    expect(p.body("x").generationConfig.thinkingConfig).toEqual({ thinkingBudget: 1024 });
  });

  it("ignores thought parts", async () => {
    const fetchImpl = stubFetch({
      json: {
        candidates: [{
          finishReason: "STOP",
          content: { parts: [{ text: "planning...", thought: true }, { text: JSON.stringify(cleanDraft) }] },
        }],
      },
    });
    const r = await new GeminiProvider("k", undefined, fetchImpl).generate(brief);
    expect(r.draft.bullets).toHaveLength(5);
  });

  it.each([
    ["truncated output", ok(cleanDraft, { finishReason: "MAX_TOKENS" }), /stopped early \(MAX_TOKENS\)/],
    ["safety stop", ok(cleanDraft, { finishReason: "SAFETY" }), /SAFETY/],
    ["non-JSON text", { json: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Sure! Here" }] } }] } }, /not valid JSON/],
    ["wrong shape", ok({ title: 5 }), /malformed draft: title must be a string/],
    ["no candidates", { json: { candidates: [] } }, /no candidates/],
    ["blocked prompt", { json: { promptFeedback: { blockReason: "OTHER" } } }, /blocked/],
    ["HTTP error", { status: 429, text: "quota exceeded" }, /Gemini API error 429: quota exceeded/],
  ])("fails loudly on %s, never falls back to placeholder text", async (_name, response, error) => {
    const p = new GeminiProvider("k", undefined, stubFetch(response));
    await expect(p.generate(brief)).rejects.toThrow(error);
  });

  it("wraps network failures", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(new GeminiProvider("k", undefined, fetchImpl).generate(brief)).rejects.toThrow(/request failed: fetch failed/);
  });
});

describe("generateMaster pipeline", () => {
  it("repairs the seller's own risky claims with the fake provider", async () => {
    const r = await generateMaster(new FakeProvider(), brief);
    expect(r.initialFindings.map((f) => f.rule)).toContain("claim.pesticide");
    expect(r.meta.repairs).toBe(1);
    expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(JSON.stringify(r.draft).toLowerCase()).not.toContain("antibacterial");
    expect(r.draft.bullets).toHaveLength(5);
    expect(r.draft.bullets.every((b) => /^[A-Z0-9]/.test(b))).toBe(true); // no half-sentences left behind
  });

  it("is deterministic offline", async () => {
    const a = await generateMaster(new FakeProvider(), brief);
    const b = await generateMaster(new FakeProvider(), brief);
    expect(a.draft).toEqual(b.draft);
  });

  it("skips repair when the first draft is clean", async () => {
    const r = await generateMaster(new FakeProvider(), { ...brief, differentiators: [] });
    expect(r.meta.repairs).toBe(0);
  });

  it("sends lint findings to the model in the repair call and keeps only an improvement", async () => {
    const bad = { ...cleanDraft, description: "Free shipping and antibacterial." };
    const fetchImpl = stubFetch(ok(bad), ok(cleanDraft));
    const r = await generateMaster(new GeminiProvider("k", undefined, fetchImpl), brief);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const repairBody = JSON.parse((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(repairBody.contents[0].parts[0].text).toContain("[promo.price]");
    expect(r.draft.description).toBe(cleanDraft.description);
    expect(r.meta).toMatchObject({ provider: "gemini", repairs: 1, inputTokens: 800 });
  });

  it("keeps the earlier draft when the repair makes things worse", async () => {
    const bad = { ...cleanDraft, description: "Free shipping." };
    const worse = { ...cleanDraft, description: "Free shipping. Cures colds. FDA approved." };
    const r = await generateMaster(new GeminiProvider("k", undefined, stubFetch(ok(bad), ok(worse))), brief);
    expect(r.draft.description).toBe("Free shipping.");
    expect(r.findings.map((f) => f.rule)).toContain("promo.price");
  });
});

describe("parseBrief", () => {
  it("requires product, brand, category and a feature", () => {
    expect(() => parseBrief({ productName: "x", brand: "y", category: "z", features: [] })).toThrow(ValidationError);
    expect(() => parseBrief({ productName: "x", brand: "", category: "z", features: ["a"] })).toThrow(/brand/);
    expect(parseBrief({ ...brief, extra: "ignored" })).not.toHaveProperty("extra");
  });
});
