import Link from "next/link";
import { RULES } from "@/lib/lint";

const steps = [
  { n: "1", title: "Brief", text: "Product, brand, features and differentiators. Only these facts go into the copy." },
  { n: "2", title: "Master listing", text: "A model on your own machine, run by Ollama, writes one listing. Rule errors get one targeted repair pass." },
  { n: "3", title: "Catalog", text: "Import a SKU CSV. Each SKU gets the master adapted with its own colour, size or pack." },
  { n: "4", title: "Check and export", text: "Every listing is linted before it leaves. Export a flat-file CSV with the issue counts per SKU." },
];

export default function Home() {
  const documented = RULES.filter((r) => r.confidence === "documented").length;
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-10 px-6 py-12">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--color-ink)] text-xs font-semibold text-white">R</div>
          <p className="text-sm font-semibold">Relistify</p>
        </div>
        <Link className="btn" href="/projects">Open projects</Link>
      </header>

      <section className="card p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-muted">Amazon catalog listings</p>
        <h1 className="mt-4 font-display text-4xl leading-tight">Write one master listing. Ship a compliant listing for every SKU.</h1>
        <p className="mt-4 max-w-2xl text-muted">
          Relistify drafts a listing from your brief, checks it against {RULES.length} listing rules (title limits,
          forbidden characters, search-term bytes, health, pesticide and promotional claims), and adapts it across your
          variants. Nothing is uploaded anywhere: you review the CSV and upload it yourself.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link className="btn-primary" href="/projects">Start a project</Link>
          <a className="btn" href="/api/lint">See the rules (JSON)</a>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        {steps.map((s) => (
          <div key={s.n} className="card p-5">
            <p className="font-mono text-xs text-muted">{s.n}</p>
            <p className="mt-1 text-sm font-semibold">{s.title}</p>
            <p className="mt-2 text-sm text-muted">{s.text}</p>
          </div>
        ))}
      </section>

      <p className="text-xs text-muted">
        {documented} rules are taken from Amazon&apos;s own help pages; the rest come from Amazon staff replies, trade
        press or category style guides, and are marked as such. Limits vary by category and change: check your category
        style guide before a large upload.
      </p>
    </main>
  );
}
