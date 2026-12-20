import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { parseProjectInput } from "@/lib/service";

export const runtime = "nodejs";

export const GET = handle(async () => NextResponse.json({ projects: getStore().listProjects() }));

export const POST = handle(async (request) => {
  const input = parseProjectInput(await readJson(request)) as { name: string; brand: string; category: string };
  return NextResponse.json({ project: getStore().createProject(input) }, { status: 201 });
});
