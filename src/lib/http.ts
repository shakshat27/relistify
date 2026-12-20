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
 * spend the Gemini quota). Requests without Origin (curl, scripts) pass.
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

export async function readText(request: Request): Promise<string> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large");
  return text;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await readText(request);
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body must be a JSON object");
  }
}

/** Wraps a handler: maps known errors to status codes, hides the rest. */
export function handle<A extends unknown[]>(fn: (request: Request, ...args: A) => Promise<Response>) {
  return async (request: Request, ...args: A): Promise<Response> => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
      return await fn(request, ...args);
    } catch (error) {
      if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (error instanceof ValidationError || error instanceof CsvError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      if (error instanceof ProviderError) return NextResponse.json({ error: error.message }, { status: 502 });
      console.error(error);
      return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
  };
}

export function notFound(): never {
  throw new HttpError(404, "Project not found");
}
