import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { providerStatus } from "@/lib/providers";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

/** Active provider and model, and whether Ollama is up with the model installed. */
export const GET = handle(async () => NextResponse.json(await providerStatus()));
