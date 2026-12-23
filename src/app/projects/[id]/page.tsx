import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getStore } from "@/lib/db";
import { projectView } from "@/lib/service";
import Workspace from "./Workspace";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const view = projectView(getStore(), (await params).id);
  if (!view) notFound();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-10">
      <Workspace initial={view} />
    </main>
  );
}
