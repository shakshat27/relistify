import { exportCsv } from "@/lib/catalog";
import { getStore } from "@/lib/db";
import { HttpError, handle, notFound } from "@/lib/http";
import { projectView } from "@/lib/service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_request, ctx: Ctx) => {
  const view = projectView(getStore(), (await ctx.params).id) ?? notFound();
  if (!view.master) throw new HttpError(409, "Generate a master listing first");
  if (!view.variants.length) throw new HttpError(409, "Import a SKU catalog first");
  const slug = view.project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "listings";
  // The BOM makes Excel read the file as UTF-8; without it "é" opens as "Ã©".
  return new Response("\ufeff" + exportCsv(view.variants), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}-listings.csv"`,
    },
  });
});
