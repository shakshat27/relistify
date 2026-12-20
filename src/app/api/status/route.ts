import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { providerFromEnv } from "@/lib/providers";

export const runtime = "nodejs";

export const GET = handle(async () => {
  try {
    const p = providerFromEnv();
    return NextResponse.json({ provider: p.name, model: p.model });
  } catch (error) {
    return NextResponse.json({ provider: null, error: (error as Error).message });
  }
});
