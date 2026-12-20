import Link from "next/link";
import { listProjects } from "@/lib/store";
import GeneratePanel from "./components/GeneratePanel";

export default async function DashboardPage() {
  const projects = await listProjects();
  return (
    <div className="min-h-screen bg-[color:var(--color-cream)] text-[color:var(--color-ink)]">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-[color:var(--color-stroke)] bg-[color:var(--color-surface)] px-6 py-4">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-[color:var(--color-ink-muted)]">Dashboard</p>
            <h1 className="font-display text-2xl">Listing drafts</h1>
          </div>
          <Link
            className="rounded-full border border-[color:var(--color-stroke)] px-4 py-2 text-xs font-semibold text-[color:var(--color-ink)]"
            href="/"
          >
            Back to home
          </Link>
        </header>

        <section className="rounded-[24px] border border-[color:var(--color-stroke)] bg-[color:var(--color-surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-[color:var(--color-ink-muted)]">Projects</p>
              <h2 className="font-display text-xl">Saved projects</h2>
            </div>
            <Link
              className="rounded-full bg-[color:var(--color-ink)] px-4 py-2 text-xs font-semibold text-white"
              href="/api/projects"
            >
              View JSON
            </Link>
          </div>
          {projects.length ? (
            <div className="mt-5 overflow-hidden rounded-2xl border border-[color:var(--color-stroke)]">
              <div className="grid grid-cols-[1.4fr_1fr_0.6fr_0.8fr] gap-2 bg-[color:var(--color-surface-muted)] px-4 py-3 text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                <span>Project</span>
                <span>Brand</span>
                <span>SKUs</span>
                <span>Status</span>
              </div>
              {projects.map((project) => (
                <div
                  key={project.id}
                  className="grid grid-cols-[1.4fr_1fr_0.6fr_0.8fr] gap-2 border-t border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
                >
                  <span className="font-medium">{project.name}</span>
                  <span className="text-[color:var(--color-ink-muted)]">{project.brand}</span>
                  <span className="text-[color:var(--color-ink-muted)]">{project.skus}</span>
                  <span className="text-[color:var(--color-ink-muted)]">{project.status}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-2xl border border-dashed border-[color:var(--color-stroke)] px-4 py-6 text-center text-sm text-[color:var(--color-ink-muted)]">
              No projects saved yet.
            </div>
          )}
        </section>

        <GeneratePanel />
      </div>
    </div>
  );
}
