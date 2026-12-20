import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { HttpError, handle, notFound, readJson } from "@/lib/http";
import { parseDraft } from "@/lib/draft";
import { lintDraft } from "@/lib/lint";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** Save a hand-edited master. Kept as a new version; nothing is overwritten. */
export const PUT = handle(async (request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const store = getStore();
  const project = store.getProject(id) ?? notFound();
  const current = store.currentMaster(id);
  if (!current) throw new HttpError(409, "Generate a master listing first");
  const draft = parseDraft((await readJson(request)).draft);
  const meta = { ...current.meta, repairs: 0 };
  const master = store.addMaster(id, current.brief, draft, meta, "edited");
  return NextResponse.json({ master, findings: lintDraft(draft, { brand: project.brand }) });
});

export const GET = handle(async (_request, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!getStore().getProject(id)) notFound();
  return NextResponse.json({ history: getStore().masterHistory(id) });
});
