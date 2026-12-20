import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getStore } from "@/lib/db";
import { providerFromEnv } from "@/lib/providers";
import { projectView } from "@/lib/service";
import Workspace from "./Workspace";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const view = projectView(getStore(), (await params).id);
  if (!view) notFound();

  let provider: { name: string; model: string } | { error: string };
  try {
    const p = providerFromEnv();
    provider = { name: p.name, model: p.model };
  } catch (e) {
    provider = { error: (e as Error).message };
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/projects" className="text-xs uppercase tracking-[0.3em] text-muted">← Projects</Link>
          <h1 className="font-display text-3xl">{view.project.name}</h1>
          <p className="text-sm text-muted">
            {view.project.brand} · {view.project.category}
          </p>
        </div>
        {"error" in provider ? (
          <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800">Provider error: {provider.error}</span>
        ) : provider.name === "fake" ? (
          <span title="Set RELISTIFY_PROVIDER=gemini to use Gemini" className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
            Offline demo provider: no AI calls
          </span>
        ) : (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">Gemini · {provider.model}</span>
        )}
      </header>
      <Workspace initial={view} />
    </main>
  );
}
