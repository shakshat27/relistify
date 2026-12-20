import { NextResponse } from "next/server";
import { addDraftToProject } from "@/lib/store";
import { generateListingDraft } from "@/lib/gemini";
import type { GenerateRequest } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json()) as GenerateRequest & {
    projectId?: string;
    allowMock?: boolean;
    model?: string;
  };

  if (!body.productName || !body.category || !body.features?.length) {
    return NextResponse.json(
      { error: "Missing required fields" },
      { status: 400 }
    );
  }

  try {
    const draft = await generateListingDraft(body, {
      allowMock: body.allowMock,
      model: body.model,
    });

    let project = null;
    if (body.projectId) {
      project = await addDraftToProject(body.projectId, draft);
    }

    return NextResponse.json({ draft, project });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
