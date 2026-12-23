import { NextResponse } from "next/server";
import { CsvError } from "./csv";
import { ValidationError } from "./draft";
import { ProviderError } from "./providers";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const MAX_BODY_BYTES = 1_000_000;

/**
 * Relistify is a local tool. Browsers send Origin on cross-site POSTs, so a
 * mismatch means some other web page is trying to drive this server (and
 * tie up the GPU). Requests without Origin (curl, scripts) pass.
 */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Bad Origin header");
  }
  if (originHost !== host) throw new HttpError(403, "Cross-origin requests are not allowed");
}

export async function readBytes(request: Request): Promise<Uint8Array> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large (limit 1 MB)");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large (limit 1 MB)");
  return bytes;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = new TextDecoder().decode(await readBytes(request));
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body must be a JSON object");
  }
}

/** Status and safe message for an error; anything unexpected is logged and hidden. */
function describe(error: unknown): { status: number; error: string } {
  if (error instanceof HttpError) return { status: error.status, error: error.message };
  if (error instanceof ValidationError || error instanceof CsvError) return { status: 400, error: error.message };
  if (error instanceof ProviderError) return { status: 502, error: error.message };
  console.error(error);
  return { status: 500, error: "Internal error" };
}

/** Wraps a handler: maps known errors to status codes, hides the rest. */
export function handle<A extends unknown[]>(fn: (request: Request, ...args: A) => Promise<Response>) {
  return async (request: Request, ...args: A): Promise<Response> => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
      return await fn(request, ...args);
    } catch (e) {
      const { status, error } = describe(e);
      return NextResponse.json({ error }, { status });
    }
  };
}

const HEARTBEAT_MS = 15_000;

/**
 * Newline-delimited JSON for slow work. `run` sends events; an exception becomes
 * a final {error, status}. Blank lines keep the connection alive in between.
 * The signal given to `run` fires when the client goes away.
 */
export function eventStream(
  clientGone: AbortSignal,
  run: (send: (event: object) => void, signal: AbortSignal) => Promise<void>
): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  if (clientGone.aborted) abort.abort();
  else clientGone.addEventListener("abort", () => abort.abort(), { once: true });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (line: string) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${line}\n`));
      };
      const send = (event: object) => write(JSON.stringify(event));
      const heartbeat = setInterval(() => write(""), HEARTBEAT_MS);
      try {
        await run(send, abort.signal);
      } catch (error) {
        send(describe(error));
      } finally {
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // Already closed: the client went away.
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
  });
}

export function notFound(): never {
  throw new HttpError(404, "Project not found");
}
