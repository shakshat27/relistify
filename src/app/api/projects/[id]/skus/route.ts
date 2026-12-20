import { NextResponse } from "next/server";
import { parseCatalog } from "@/lib/catalog";
import { getStore } from "@/lib/db";
import { handle, notFound, readText } from "@/lib/http";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** Replace the project's SKU list with a catalog CSV (text/csv body). */
export const PUT = handle(async (request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const store = getStore();
  if (!store.getProject(id)) notFound();
  const skus = parseCatalog(await readText(request));
  store.replaceSkus(id, skus);
  return NextResponse.json({ count: skus.length });
});
