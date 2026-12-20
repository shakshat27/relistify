import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { parseBrief } from "@/lib/draft";
import { handle, notFound, readJson } from "@/lib/http";
import { generateMaster } from "@/lib/pipeline";
import { providerFromEnv } from "@/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };

/** Generate a new master listing from a brief. The provider is server config only. */
export const POST = handle(async (request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const store = getStore();
  const project = store.getProject(id) ?? notFound();
  const body = await readJson(request);
  // The project's brand wins, so lint and title rules match what gets exported.
  const brief = parseBrief({ ...(body.brief as object), brand: project.brand });
  const result = await generateMaster(providerFromEnv(), brief);
  const master = store.addMaster(id, brief, result.draft, result.meta, "generated");
  return NextResponse.json({ master, findings: result.findings, initialFindings: result.initialFindings });
});
