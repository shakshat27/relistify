import { NextResponse } from "next/server";
import { parseDraft } from "@/lib/draft";
import { handle, readJson } from "@/lib/http";
import { lintDraft, RULES } from "@/lib/lint";

export const runtime = "nodejs";

/** Lint any listing: { draft, brand? }. Pure, free, no model call. */
export const POST = handle(async (request) => {
  const body = await readJson(request);
  const draft = parseDraft(body.draft);
  const brand = typeof body.brand === "string" ? body.brand : undefined;
  return NextResponse.json({ findings: lintDraft(draft, { brand }) });
});

export const GET = handle(async () => NextResponse.json({ rules: RULES }));
