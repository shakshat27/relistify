import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseBrief, ValidationError } from "../src/lib/draft";
import { autofix, lintDraft } from "../src/lib/lint";
import { isCloudModel, MAX_OUTPUT_TOKENS, OllamaClient, parseOllamaHost, patientFetch } from "../src/lib/ollama";
import { generateMaster } from "../src/lib/pipeline";
import { CancelledError, DEFAULT_MODEL, FakeProvider, providerFromEnv, providerStatus, repairPrompt } from "../src/lib/providers";
import type { ListingDraft } from "../src/lib/types";
import { brief, cleanDraft } from "./fixtures";

// No test here talks to Ollama. Calls go to a stub fetch; the transport tests
// use a throwaway HTTP server in this process.
type Reply = { status?: number; json?: unknown; text?: string };

/** Answers /api/show with `show` and /api/chat with `chats` in order (the last one repeats). */
function stubOllama(chats: Reply[], show: Reply = { json: {} }) {
  const sent: Array<Record<string, never> & { [k: string]: unknown }> = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const isChat = String(url).endsWith("/api/chat");
    if (isChat) sent.push(JSON.parse(init.body as string));
    const r = isChat ? chats[Math.min(sent.length, chats.length) - 1] : show;
    return new Response(r.text ?? JSON.stringify(r.json), { status: r.status ?? 200 });
  });
  const prompt = (i: number) => (sent[i].messages as Array<{ content: string }>)[1].content;
  return { fetchImpl: fn as unknown as typeof fetch, fn, sent, prompt };
}

const reply = (content: unknown, extra: Record<string, unknown> = {}): Reply => ({
  json: {
    message: { role: "assistant", content: typeof content === "string" ? content : JSON.stringify(content) },
    done: true,
    done_reason: "stop",
    prompt_eval_count: 400,
    eval_count: 300,
    ...extra,
  },
});

const ollama = (fetchImpl: typeof fetch, env: Record<string, string> = {}) => providerFromEnv(env, fetchImpl);
const failing = (error: unknown) => vi.fn(async () => { throw error; }) as unknown as typeof fetch;

describe("parseOllamaHost", () => {
  it.each([
    [undefined, "http://127.0.0.1:11434"],
    ["", "http://127.0.0.1:11434"],
    ["0.0.0.0", "http://127.0.0.1:11434"],
    ["0.0.0.0:8080", "http://127.0.0.1:8080"],
    [":9000", "http://127.0.0.1:9000"],
    ["gpu-box", "http://gpu-box:11434"],
    [" 192.168.1.5:11500 ", "http://192.168.1.5:11500"],
    ["http://gpu-box", "http://gpu-box"],
    ["https://gpu.example/ollama/", "https://gpu.example/ollama"],
    ["http://0.0.0.0:11434/", "http://127.0.0.1:11434"],
    ["::", "http://[::1]:11434"],
    ["[::]:11434", "http://[::1]:11434"],
    ["[::1]:9000", "http://[::1]:9000"],
    ["localhost:99999", "http://localhost:11434"],
    ["http://user:secret@gpu-box:1234", "http://gpu-box:1234"],
  ])("%j -> %s", (raw, url) => {
    expect(parseOllamaHost(raw)).toBe(url);
  });

  it("rejects other schemes and nonsense", () => {
    expect(() => parseOllamaHost("ftp://x")).toThrow(/http or https/);
    expect(() => parseOllamaHost("bad host")).toThrow(/not a valid address/);
  });
});

describe("providerFromEnv", () => {
  it("defaults to local Ollama with the default model", () => {
    const p = providerFromEnv({});
    expect([p.name, p.model]).toEqual(["ollama", DEFAULT_MODEL]);
    expect(providerFromEnv({ RELISTIFY_PROVIDER: "fake" }).name).toBe("fake");
    expect(providerFromEnv({ RELISTIFY_MODEL: "hf.co/org/Model-GGUF:Q4_K_M" }).model).toBe("hf.co/org/Model-GGUF:Q4_K_M");
  });

  it("explains a leftover setting from an older provider", () => {
    expect(() => providerFromEnv({ RELISTIFY_PROVIDER: "other" })).toThrow(/is "other", which is not supported.*"ollama" or "fake"/);
  });

  it.each([
    [{ RELISTIFY_NUM_CTX: "2048" }, /RELISTIFY_NUM_CTX must be a whole number from 4096/],
    [{ RELISTIFY_NUM_CTX: "8k" }, /got "8k"/],
    [{ RELISTIFY_TIMEOUT_MS: "-1" }, /RELISTIFY_TIMEOUT_MS/],
    [{ RELISTIFY_MODEL: "bad model;" }, /not a valid Ollama model name/],
  ])("rejects %j", (env, error) => {
    expect(() => providerFromEnv(env)).toThrow(error);
  });

  it("refuses cloud models and ollama.com unless allowed", () => {
    expect(["a:cloud", "a:120b-cloud", "a:Cloud"].every(isCloudModel)).toBe(true);
    expect(["cloud", "a:8b", "cloud/a", "cloudy:8b"].some(isCloudModel)).toBe(false);
    expect(() => providerFromEnv({ RELISTIFY_MODEL: "gpt-oss:120b-cloud" })).toThrow(/leave this machine.*RELISTIFY_ALLOW_CLOUD=1/);
    expect(() => providerFromEnv({ OLLAMA_HOST: "https://ollama.com" })).toThrow(/off this machine/);
    expect(providerFromEnv({ RELISTIFY_MODEL: "gpt-oss:120b-cloud", RELISTIFY_ALLOW_CLOUD: "1" }).model).toBe("gpt-oss:120b-cloud");
  });
});

describe("OllamaProvider (stubbed fetch)", () => {
  it("sends a non-streaming, schema-constrained request that can't be cut silently", async () => {
    const stub = stubOllama([reply(cleanDraft)]);
    const result = await ollama(stub.fetchImpl, { OLLAMA_HOST: "0.0.0.0:11434", RELISTIFY_NUM_CTX: "16384" }).generate(brief);
    expect(result).toMatchObject({ draft: cleanDraft, inputTokens: 400, outputTokens: 300 });
    expect(stub.fn.mock.calls.map((c) => c[0])).toEqual(["http://127.0.0.1:11434/api/show", "http://127.0.0.1:11434/api/chat"]);
    expect(stub.sent[0]).toMatchObject({
      model: DEFAULT_MODEL,
      stream: false,
      think: false,
      truncate: false,
      shift: false,
      options: { num_ctx: 16384, num_predict: MAX_OUTPUT_TOKENS },
      format: { type: "object", required: ["title", "bullets", "description", "searchTerms", "imageGuidance"] },
    });
    expect(stub.prompt(0)).toContain("AuraSip");
    // The shape is in the prompt too, for Ollama versions that ignore `format`.
    for (const key of ["title:", "bullets:", "description:", "searchTerms:", "imageGuidance:"]) expect(stub.prompt(0)).toContain(key);
  });

  it("accepts JSON in a code fence, after leaked thinking, and with Markdown habits", async () => {
    const messy = { ...cleanDraft, title: `**${cleanDraft.title}**`, bullets: cleanDraft.bullets.map((b) => `- ${b}`) };
    const stub = stubOllama([reply("<think>hmm</think>\n```json\n" + JSON.stringify(messy) + "\n```")]);
    expect((await ollama(stub.fetchImpl).generate(brief)).draft).toEqual(cleanDraft);
  });

  it("retries an unusable reply once, saying what was wrong", async () => {
    const stub = stubOllama([reply("Sure! Here is your listing"), reply(cleanDraft)]);
    const r = await ollama(stub.fetchImpl).generate(brief);
    expect(r.draft).toEqual(cleanDraft);
    expect(r.inputTokens).toBe(800);
    expect(stub.prompt(1)).toContain("rejected: the reply is not valid JSON");
  });

  it.each([
    ["non-JSON text twice", reply("Sure! Here"), /two tries: the reply is not valid JSON\. Update Ollama/],
    ["wrong type", reply({ ...cleanDraft, title: 5 }), /title must be a string/],
    ["missing field", reply({ title: "x" }), /"bullets" is missing/],
    ["array", reply([1]), /not a JSON object/],
    ["reply cut at the limit", reply(cleanDraft, { done_reason: "length" }), /reply limit/],
    ["other stop reason", reply(cleanDraft, { done_reason: "load" }), /stopped early \(load\)/],
    ["unfinished reply", reply(cleanDraft, { done: false, done_reason: undefined }), /stopped early \(incomplete reply\)/],
    ["prompt overflow", { status: 400, json: { error: "the prompt is longer than the context length currently available" } }, /raise RELISTIFY_NUM_CTX/],
    ["out of memory", { status: 500, json: { error: "model requires more system memory (9 GiB) than is available" } }, /ran out of memory.*smaller model/],
    ["busy server", { status: 503, json: { error: "server busy" } }, /Ollama error 503: server busy/],
    ["something that isn't Ollama", { text: "<html>hi</html>" }, /doesn't answer like Ollama/],
  ])("fails clearly on %s, never falls back to placeholder text", async (_name, response, error) => {
    await expect(ollama(stubOllama([response as Reply]).fetchImpl).generate(brief)).rejects.toThrow(error);
  });

  it("names the pull command when the model is missing, before sending the brief", async () => {
    const stub = stubOllama([], { status: 404, json: { error: "model 'qwen3.5:4b' not found" } });
    await expect(ollama(stub.fetchImpl).generate(brief)).rejects.toThrow(`Run: ollama pull ${DEFAULT_MODEL}`);
    expect(stub.sent).toHaveLength(0);
  });

  it("refuses a local alias of a cloud model before sending the brief", async () => {
    const show = { json: { remote_host: "https://ollama.com:443", remote_model: "gpt-oss:120b" } };
    const stub = stubOllama([reply(cleanDraft)], show);
    await expect(ollama(stub.fetchImpl, { RELISTIFY_MODEL: "my-writer" }).generate(brief)).rejects.toThrow(/Ollama's cloud/);
    expect(stub.sent).toHaveLength(0);
    const allowed = stubOllama([reply(cleanDraft)], show);
    await ollama(allowed.fetchImpl, { RELISTIFY_MODEL: "my-writer", RELISTIFY_ALLOW_CLOUD: "true" }).generate(brief);
    expect(allowed.sent).toHaveLength(1);
  });

  it("refuses a brief that may not fit the context, before any call", async () => {
    const stub = stubOllama([reply(cleanDraft)]);
    const long = { ...brief, features: Array.from({ length: 15 }, () => "steel ".repeat(80)) };
    await expect(ollama(stub.fetchImpl, { RELISTIFY_NUM_CTX: "4096" }).generate(long)).rejects.toThrow(/too long.*RELISTIFY_NUM_CTX to at least \d+/);
    expect(stub.fn).not.toHaveBeenCalled();
  });

  it("explains a server that is not running", async () => {
    const refused = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    await expect(ollama(failing(refused)).generate(brief)).rejects.toThrow(/Can't reach Ollama at http:\/\/127\.0\.0\.1:11434 \(ECONNREFUSED\).*ollama serve/);
  });

  it("separates a timeout from a cancel", async () => {
    const hang = ((url: string, init: RequestInit) =>
      String(url).endsWith("/api/show")
        ? Promise.resolve(new Response("{}"))
        : new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch;
    const p = ollama(hang, { RELISTIFY_TIMEOUT_MS: "1000" });
    await expect(p.generate(brief)).rejects.toThrow(/did not finish within 1 s.*RELISTIFY_TIMEOUT_MS/);
    const cancel = new AbortController();
    setTimeout(() => cancel.abort(), 20);
    await expect(p.generate(brief, cancel.signal)).rejects.toThrow(CancelledError);
  });
});

describe("provider status", () => {
  it.each([
    ["ready", { json: {} }],
    ["model-missing", { status: 404, json: { error: "model 'x' not found" } }],
    ["refused", { json: { remote_host: "https://ollama.com" } }],
    ["error", { status: 500, json: { error: "boom" } }],
    ["error", { text: "<html>" }],
  ])("%s", async (state, show) => {
    const stub = stubOllama([], show as Reply);
    expect(await providerStatus({}, stub.fetchImpl)).toMatchObject({ provider: "ollama", model: DEFAULT_MODEL, state, host: "http://127.0.0.1:11434" });
    expect(stub.sent).toHaveLength(0);
  });

  it("reports an unreachable server and a settings mistake without throwing", async () => {
    expect(await providerStatus({}, failing(new Error("down")))).toMatchObject({ state: "unreachable" });
    expect(await providerStatus({ RELISTIFY_NUM_CTX: "x" })).toMatchObject({ provider: null, state: "misconfigured" });
    expect(await providerStatus({ RELISTIFY_PROVIDER: "fake" })).toEqual({ provider: "fake", model: "fake-1", state: "ready" });
  });
});

describe("patientFetch", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });
  const listen = async (handler: Parameters<typeof createServer>[1]) => {
    server = createServer(handler);
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  it("posts and reads UTF-8 split across chunks", async () => {
    const url = await listen((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const bytes = Buffer.from(JSON.stringify({ got: JSON.parse(body), method: req.method }));
        res.writeHead(404);
        res.write(bytes.subarray(0, 9));
        setTimeout(() => res.end(bytes.subarray(9)), 10);
      });
    });
    const res = await patientFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify("é漢") });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ got: "é漢", method: "POST" });
  });

  it("aborts, closing the connection so Ollama stops generating", async () => {
    let closed: () => void;
    const gone = new Promise<void>((r) => (closed = r));
    const url = await listen((_req, res) => void res.on("close", () => closed()));
    const cancel = new AbortController();
    const pending = patientFetch(url, { signal: cancel.signal });
    setTimeout(() => cancel.abort(), 30);
    await expect(pending).rejects.toThrow();
    await gone;
  });

  it("surfaces a refused connection through the client", async () => {
    const url = await listen(() => {});
    await new Promise((r) => server!.close(r));
    const client = new OllamaClient({ host: url, model: "m", numCtx: 8192, timeoutMs: 1000, allowCloud: false });
    expect(await client.check()).toMatchObject({ state: "unreachable", message: expect.stringContaining("ECONNREFUSED") });
  });
});

describe("generateMaster pipeline", () => {
  const pipeline = (chats: Reply[]) => {
    const stub = stubOllama(chats);
    return { stub, run: () => generateMaster(ollama(stub.fetchImpl), brief) };
  };
  const errors = (d: ListingDraft) => lintDraft(d, { brand: brief.brand }).filter((f) => f.severity === "error").map((f) => f.rule);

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

  it("asks only for the broken fields and lists every problem in them", async () => {
    const bad = { ...cleanDraft, description: "Free shipping, buy now, and antibacterial." };
    const { stub } = pipeline([reply(bad), reply({ description: cleanDraft.description, title: "Hijacked" })]);
    const stages: string[] = [];
    const r = await generateMaster(ollama(stub.fetchImpl), brief, { onStage: (s) => stages.push(s) });
    expect(stages).toEqual(["writing", "repairing"]);
    expect((stub.sent[1].format as { required: string[] }).required).toEqual(["description"]);
    for (const claim of ["Free shipping", "buy now", "antibacterial"]) expect(stub.prompt(1)).toContain(`"${claim}"`);
    expect(r.draft).toEqual(autofix(cleanDraft, { brand: brief.brand })); // the title it wasn't asked for is ignored
    expect(r.meta).toMatchObject({ provider: "ollama", repairs: 1, inputTokens: 800 });
  });

  it("replaces only the flagged bullet", async () => {
    const bullets = [...cleanDraft.bullets];
    bullets[2] = "Antibacterial steel.";
    const rewritten = cleanDraft.bullets.map((_, i) => `Rewritten bullet number ${i + 1}.`);
    const r = await pipeline([reply({ ...cleanDraft, bullets }), reply({ bullets: rewritten })]).run();
    expect(r.draft.bullets).toEqual([bullets[0], bullets[1], rewritten[2], bullets[3], bullets[4]]);
  });

  it("keeps a good field from a repair that spoils another one", async () => {
    const bad = { ...cleanDraft, title: "AuraSip Bottle!!, free shipping", description: "Free shipping." };
    const fix = { title: cleanDraft.title, description: "Free shipping. Cures colds. FDA approved." };
    const r = await pipeline([reply(bad), reply(fix)]).run();
    expect(r.draft.title).toBe(cleanDraft.title);
    expect(r.draft.description).toBe("Free shipping.");
    expect(errors(r.draft)).toEqual(["promo.price"]);
  });

  it("keeps the first draft when a repair is no better", async () => {
    const bad = { ...cleanDraft, description: "Free shipping." };
    const r = await pipeline([reply(bad), reply({ description: "On sale." })]).run();
    expect(r.draft.description).toBe("Free shipping.");
  });

  it("keeps the first draft when the repair call fails", async () => {
    const bad = { ...cleanDraft, description: "Free shipping." };
    const r = await pipeline([reply(bad), { status: 500, json: { error: "runner crashed" } }]).run();
    expect(r.draft.description).toBe("Free shipping.");
    expect(r.repairError).toMatch(/runner crashed/);
    expect(r.meta.repairs).toBe(0);
  });

  it("does not turn a cancelled repair into a saved draft", async () => {
    const cancel = new AbortController();
    const bad = { ...cleanDraft, description: "Free shipping." };
    const provider = ollama(stubOllama([reply(bad)]).fetchImpl);
    provider.repair = async () => { throw new CancelledError(); };
    await expect(generateMaster(provider, brief, { signal: cancel.signal })).rejects.toThrow(CancelledError);
  });

  it("tells the model by how much to shorten a long title", () => {
    const draft = { ...cleanDraft, title: "AuraSip ".padEnd(230, "x") };
    expect(repairPrompt(brief, draft, lintDraft(draft, { brand: "AuraSip" }))).toContain("Cut at least 150 characters");
  });
});

describe("parseBrief", () => {
  it("requires product, brand, category and a feature", () => {
    expect(() => parseBrief({ productName: "x", brand: "y", category: "z", features: [] })).toThrow(ValidationError);
    expect(() => parseBrief({ productName: "x", brand: "", category: "z", features: ["a"] })).toThrow(/brand/);
    expect(() => parseBrief({ ...brief, features: ["ok", "x".repeat(501)] })).toThrow("features line 2 is longer than 500 characters");
    expect(parseBrief({ ...brief, extra: "ignored" })).not.toHaveProperty("extra");
  });
});
