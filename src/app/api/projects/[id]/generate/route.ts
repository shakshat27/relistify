import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { parseBrief } from "@/lib/draft";
import { eventStream, HttpError, handle, notFound, readJson } from "@/lib/http";
import { generateMaster, type Stage } from "@/lib/pipeline";
import { providerFromEnv } from "@/lib/providers";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** Projects being generated in this process; a second request would only queue behind the first. */
const running = new Set<string>();

/**
 * Generate a new master listing from a brief. The provider is server config only.
 *
 * Replies with one JSON object, or, for `Accept: application/x-ndjson`, with one
 * event per line: {stage}, then {result} or {error}. A local model can take
 * minutes, and some browsers drop a request that stays silent for five.
 */
export const POST = handle(async (request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const store = getStore();
  const project = store.getProject(id) ?? notFound();
  const body = await readJson(request);
  // The project's brand wins, so lint and title rules match what gets exported.
  const brief = parseBrief({ ...(body.brief as object), brand: project.brand });
  const provider = providerFromEnv();
  if (running.has(id)) throw new HttpError(409, "This project is already generating. Wait for it to finish or cancel it.");
  running.add(id);

  const generate = async (signal: AbortSignal, onStage?: (stage: Stage) => void) => {
    try {
      const { draft, meta, ...rest } = await generateMaster(provider, brief, { signal, onStage });
      if (!store.getProject(id)) throw new HttpError(404, "The project was deleted while its listing was being written");
      return { master: store.addMaster(id, brief, draft, meta, "generated"), ...rest };
    } finally {
      running.delete(id);
    }
  };

  if (request.headers.get("accept")?.includes("application/x-ndjson")) {
    return eventStream(request.signal, async (send, signal) => {
      send({ result: await generate(signal, (stage) => send({ stage })) });
    });
  }
  return NextResponse.json(await generate(request.signal));
});
