import Link from "next/link";
import { connection } from "next/server";
import { getStore } from "@/lib/db";
import ProviderBadge from "@/app/components/ProviderBadge";
import NewProjectForm from "./NewProjectForm";

export default async function ProjectsPage() {
  await connection(); // reads the local database: render per request
  const projects = getStore().listProjects();
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/" className="text-xs uppercase tracking-[0.3em] text-muted">Relistify</Link>
          <h1 className="font-display text-3xl">Projects</h1>
        </div>
        <ProviderBadge />
      </header>

      <section className="card p-6">
        <h2 className="font-display text-xl">New product family</h2>
        <p className="mt-1 text-sm text-muted">One project = one master listing, adapted to every SKU in its catalog.</p>
        <NewProjectForm />
      </section>

      <section className="card overflow-x-auto">
        {projects.length ? (
          <table className="w-full text-sm">
            <thead className="bg-[color:var(--color-surface-muted)] text-left text-xs uppercase tracking-[0.15em] text-muted">
              <tr>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Brand</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">SKUs</th>
                <th className="px-4 py-3">Master</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="border-t border-[color:var(--color-stroke)] hover:bg-[color:var(--color-cream)]">
                  <td className="px-4 py-3 font-medium">
                    <Link className="underline-offset-2 hover:underline" href={`/projects/${p.id}`}>{p.name}</Link>
                  </td>
                  <td className="px-4 py-3 text-muted">{p.brand}</td>
                  <td className="px-4 py-3 text-muted">{p.category}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.skuCount}</td>
                  <td className="px-4 py-3 text-muted">{p.hasMaster ? "Generated" : "Not yet"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="px-6 py-10 text-center text-sm text-muted">
            No projects yet. Create one above, or run <code className="font-mono">npm run demo</code> to load a sample catalog.
          </p>
        )}
      </section>
    </main>
  );
}
