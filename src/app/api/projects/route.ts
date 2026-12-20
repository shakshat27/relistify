import { NextResponse } from "next/server";
import { createProject, listProjects } from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  const projects = await listProjects();
  return NextResponse.json({ projects });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    name?: string;
    brand?: string;
    skus?: number;
    owner?: string;
  };

  if (!body.name || !body.brand || typeof body.skus !== "number") {
    return NextResponse.json(
      { error: "Missing required fields" },
      { status: 400 }
    );
  }

  const project = await createProject({
    name: body.name,
    brand: body.brand,
    skus: body.skus,
    owner: body.owner,
  });

  return NextResponse.json({ project }, { status: 201 });
}
