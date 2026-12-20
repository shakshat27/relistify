import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { handle, notFound, readJson } from "@/lib/http";
import { parseProjectInput, projectView } from "@/lib/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_request, ctx: Ctx) => {
  const view = projectView(getStore(), (await ctx.params).id);
  return view ? NextResponse.json(view) : notFound();
});

export const PATCH = handle(async (request, ctx: Ctx) => {
  const patch = parseProjectInput(await readJson(request), true);
  const project = getStore().updateProject((await ctx.params).id, patch);
  return project ? NextResponse.json({ project }) : notFound();
});

export const DELETE = handle(async (_request, ctx: Ctx) =>
  getStore().deleteProject((await ctx.params).id) ? new NextResponse(null, { status: 204 }) : notFound()
);
