// Client for a local Ollama server (native HTTP API, no SDK).
//
// Three things Ollama does that this file guards against:
//  - Prompts longer than num_ctx are cut silently. We size num_ctx ourselves,
//    refuse prompts that may not fit, and send truncate/shift: false.
//  - `format` is a request, not a promise: some versions ignore it when
//    thinking is off (ollama#14645, fixed in 0.31.2). Replies are always
//    parsed and validated, with one retry.
//  - Cloud models run through the same local endpoint and send the prompt to
//    ollama.com. They are refused unless explicitly allowed.
import http from "node:http";
import https from "node:https";

/** A model or configuration problem with a message the user can act on. */
export class ProviderError extends Error {}

/** The caller gave up (closed the tab, pressed Cancel). */
export class CancelledError extends ProviderError {
  constructor() {
    super("Generation was cancelled; nothing was saved");
  }
}

// ---------------------------------------------------------------- settings

const LOOPBACK: Record<string, string> = { "": "127.0.0.1", "0.0.0.0": "127.0.0.1", "[::]": "[::1]" };

/**
 * Base URL from OLLAMA_HOST, following Ollama's own rules: scheme and port are
 * optional, the port defaults to 11434 (80/443 when a scheme is given), and a
 * bind-all address becomes loopback because clients can't connect to it.
 */
export function parseOllamaHost(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value)?.[1].toLowerCase();
  if (scheme && scheme !== "http" && scheme !== "https") {
    throw new ProviderError(`OLLAMA_HOST must be http or https, got "${scheme}"`);
  }
  let rest = scheme ? value.slice(value.indexOf("://") + 3) : value;
  rest = rest.slice(rest.lastIndexOf("@", rest.includes("/") ? rest.indexOf("/") : undefined) + 1);
  const slash = rest.indexOf("/");
  const path = slash === -1 ? "" : rest.slice(slash).replace(/\/+$/, "");
  const hostport = slash === -1 ? rest : rest.slice(0, slash);

  let host = hostport;
  let port = "";
  const bareIpv6 = !hostport.startsWith("[") && hostport.split(":").length > 2;
  if (bareIpv6) host = `[${hostport}]`;
  else {
    const m = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/.exec(hostport);
    if (m) [host, port] = [m[1], m[2] ?? ""];
  }
  const fallback = scheme === "https" ? "443" : scheme === "http" ? "80" : "11434";
  if (!/^\d+$/.test(port) || Number(port) > 65535) port = fallback;
  host = LOOPBACK[host] ?? host;
  try {
    return new URL(`${scheme ?? "http"}://${host}:${port}${path}`).href.replace(/\/$/, "");
  } catch {
    throw new ProviderError("OLLAMA_HOST is not a valid address; use host:port, e.g. 127.0.0.1:11434");
  }
}

/** True for names Ollama runs on its cloud: "name:cloud" and "name:120b-cloud". */
export function isCloudModel(model: string): boolean {
  const tag = model.slice(model.lastIndexOf(":") + 1).toLowerCase();
  return model.includes(":") && !tag.includes("/") && (tag === "cloud" || tag.endsWith("-cloud"));
}

/** Tokens reserved for the reply: a full listing is about 1,500. */
export const MAX_OUTPUT_TOKENS = 3072;

/**
 * Upper-bound token estimate. English runs near 4 bytes per token; 3 leaves
 * margin for other scripts and punctuation.
 */
export const estimateTokens = (text: string) => Math.ceil(new TextEncoder().encode(text).length / 3) + 64;

export type OllamaSettings = {
  /** Base URL from parseOllamaHost. */
  host: string;
  model: string;
  numCtx: number;
  timeoutMs: number;
  allowCloud: boolean;
};

// ---------------------------------------------------------------- transport

/**
 * fetch() over node:http. Node's built-in fetch gives up when response headers
 * take longer than 300 seconds, and a non-streaming reply sends its headers
 * only once the whole answer is ready. Here only the caller's signal counts.
 */
export const patientFetch: typeof fetch = (input, init) =>
  new Promise<Response>((resolve, reject) => {
    const url = new URL(String(input));
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method: init?.method ?? "GET",
        headers: init?.headers as http.OutgoingHttpHeaders,
        signal: init?.signal ?? undefined,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve(new Response(Buffer.concat(chunks).toString("utf-8"), { status: response.statusCode ?? 502 }))
        );
      }
    );
    request.on("error", reject);
    request.end(init?.body as string | undefined);
  });

// ---------------------------------------------------------------- client

type ChatResponse = {
  message?: { content?: string };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
};

export type OllamaCheck =
  | { state: "ready" }
  | { state: "unreachable" | "model-missing" | "refused" | "error"; message: string };

export type JsonReply<T> = { value: T; inputTokens?: number; outputTokens?: number };

/** Pulls the JSON out of a reply that ignored `format`: a code fence or leaked thinking. */
function parseReply(text: string): unknown {
  const body = text.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i, "");
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  try {
    return JSON.parse(fenced ? fenced[1] : body);
  } catch {
    throw new Error("the reply is not valid JSON");
  }
}

export class OllamaClient {
  constructor(
    readonly settings: OllamaSettings,
    private fetchImpl: typeof fetch = patientFetch
  ) {
    const { host, model, allowCloud } = settings;
    if (!/^[\w.-]+([:/][\w.-]+)*$/.test(model)) throw new ProviderError(`"${model}" is not a valid Ollama model name`);
    if (allowCloud) return;
    if (isCloudModel(model)) throw new ProviderError(this.cloudMessage());
    if (/(^|\.)ollama\.com$/.test(new URL(host).hostname)) {
      throw new ProviderError(
        "OLLAMA_HOST points to ollama.com, which would send your briefs off this machine. Use a local server, or set RELISTIFY_ALLOW_CLOUD=1 to allow it."
      );
    }
  }

  private cloudMessage() {
    return `${this.settings.model} runs on Ollama's cloud, so your briefs would leave this machine. Pick a local model, or set RELISTIFY_ALLOW_CLOUD=1 to allow it.`;
  }

  private async post(path: string, body: unknown, timeoutMs: number, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.settings.host}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      return { status: response.status, ok: response.ok, text: await response.text() };
    } catch (error) {
      if (signal?.aborted) throw new CancelledError();
      if (timeout.aborted) {
        throw new ProviderError(
          path === "/api/chat"
            ? `${this.settings.model} did not finish within ${Math.round(timeoutMs / 1000)} s. Use a smaller model or raise RELISTIFY_TIMEOUT_MS.`
            : `Ollama at ${this.settings.host} did not respond within ${Math.round(timeoutMs / 1000)} s.`
        );
      }
      const e = error as Error & { code?: string; cause?: { code?: string } };
      const code = e.code ?? e.cause?.code;
      throw new ProviderError(
        code === "ECONNRESET"
          ? "Ollama closed the connection before answering. It may have crashed or run out of memory; check its log and try again."
          : `Can't reach Ollama at ${this.settings.host}${code ? ` (${code})` : ""}. Start the Ollama app or run "ollama serve", or set OLLAMA_HOST.`
      );
    }
  }

  private httpError(status: number, text: string) {
    let detail = text;
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === "string") detail = parsed.error;
    } catch {
      // Not JSON (a proxy page, say): show the start of it as is.
    }
    detail = detail.trim().slice(0, 300);
    const { model, numCtx } = this.settings;
    if (status === 404 && /not found/i.test(detail) && /model/i.test(detail)) {
      return new ProviderError(`${model} is not installed in Ollama. Run: ollama pull ${model}`);
    }
    if (/context (length|size)|available context/i.test(detail)) {
      return new ProviderError(`The brief doesn't fit the model's ${numCtx}-token context. Shorten it or raise RELISTIFY_NUM_CTX.`);
    }
    if (/memory/i.test(detail)) {
      return new ProviderError(`Ollama ran out of memory: ${detail}. Use a smaller model or lower RELISTIFY_NUM_CTX.`);
    }
    return new ProviderError(`Ollama error ${status}: ${detail || "no details given"}`);
  }

  /** Confirms the server is up and the model is installed and local. Loads nothing. */
  private async inspect(timeoutMs: number, signal?: AbortSignal): Promise<OllamaCheck> {
    let reply: Awaited<ReturnType<OllamaClient["post"]>>;
    try {
      reply = await this.post("/api/show", { model: this.settings.model }, timeoutMs, signal);
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      return { state: "unreachable", message: (error as Error).message };
    }
    if (!reply.ok) {
      return { state: reply.status === 404 ? "model-missing" : "error", message: this.httpError(reply.status, reply.text).message };
    }
    let info: { remote_host?: string; remote_model?: string };
    try {
      info = JSON.parse(reply.text) ?? {};
    } catch {
      return { state: "error", message: `The server at ${this.settings.host} doesn't answer like Ollama. Check OLLAMA_HOST.` };
    }
    // A local name can be an alias for a cloud model; only the server knows.
    if ((info.remote_host || info.remote_model) && !this.settings.allowCloud) {
      return { state: "refused", message: this.cloudMessage() };
    }
    return { state: "ready" };
  }

  check(timeoutMs = 3_000) {
    return this.inspect(timeoutMs);
  }

  /** The /api/chat body; public for tests. */
  body(system: string, prompt: string, schema: object) {
    return {
      model: this.settings.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      stream: false,
      // Listings need no reasoning, and thinking tokens would eat the reply budget.
      think: false,
      format: schema,
      // Fail instead of silently dropping part of the prompt.
      truncate: false,
      shift: false,
      options: { num_ctx: this.settings.numCtx, num_predict: MAX_OUTPUT_TOKENS, temperature: 0.3 },
    };
  }

  /**
   * Ask for JSON and check it with `validate`, which throws to reject. One
   * rejected reply is retried with the reason; nothing is ever filled in.
   */
  async chatJson<T>(
    system: string,
    prompt: string,
    schema: object,
    validate: (value: unknown) => T,
    signal?: AbortSignal
  ): Promise<JsonReply<T>> {
    const { model, numCtx, timeoutMs } = this.settings;
    const budget = numCtx - MAX_OUTPUT_TOKENS;
    const needed = estimateTokens(system + prompt);
    if (needed > budget) {
      throw new ProviderError(
        `The brief is too long for the model's context: about ${needed} tokens, with room for ${budget}. Shorten it or set RELISTIFY_NUM_CTX to at least ${needed + MAX_OUTPUT_TOKENS}.`
      );
    }
    const check = await this.inspect(10_000, signal);
    if (check.state !== "ready") throw new ProviderError(check.message);

    let inputTokens = 0;
    let outputTokens = 0;
    let rejected = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const ask = rejected ? `${prompt}\n\nYour last reply was rejected: ${rejected}. Reply with the JSON object only.` : prompt;
      const reply = await this.post("/api/chat", this.body(system, ask, schema), timeoutMs, signal);
      if (!reply.ok) throw this.httpError(reply.status, reply.text);
      let data: ChatResponse;
      try {
        data = JSON.parse(reply.text) ?? {};
      } catch {
        throw new ProviderError(`The server at ${this.settings.host} doesn't answer like Ollama. Check OLLAMA_HOST.`);
      }
      inputTokens += data.prompt_eval_count ?? 0;
      outputTokens += data.eval_count ?? 0;
      if (data.done_reason === "length") {
        throw new ProviderError(`${model} ran past the ${MAX_OUTPUT_TOKENS}-token reply limit, so the reply was cut off. Try again or use another model.`);
      }
      if (data.done !== true || (data.done_reason && data.done_reason !== "stop")) {
        throw new ProviderError(`${model} stopped early (${data.done_reason ?? "incomplete reply"}). Try again.`);
      }
      try {
        const value = validate(parseReply(data.message?.content ?? ""));
        return { value, inputTokens: inputTokens || undefined, outputTokens: outputTokens || undefined };
      } catch (error) {
        rejected = (error as Error).message;
      }
    }
    throw new ProviderError(
      `${model} did not return a usable listing in two tries: ${rejected}. Update Ollama (0.31.2 fixed a bug that ignored the output format) or use a larger model.`
    );
  }
}
