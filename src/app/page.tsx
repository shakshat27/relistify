import Link from "next/link";

export default function Home() {
  return (
    <div className="min-h-screen bg-[color:var(--color-cream)] text-[color:var(--color-ink)]">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--color-ink)] text-xs font-semibold text-white">
            R
          </div>
          <div>
            <p className="text-sm font-semibold">Relistify</p>
            <p className="text-xs text-muted">Hobby listing helper</p>
          </div>
        </div>
        <Link
          className="rounded-full border border-[color:var(--color-stroke)] px-4 py-2 text-sm font-medium text-[color:var(--color-ink)] transition hover:border-[color:var(--color-ink)]"
          href="/dashboard"
        >
          Open dashboard
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-6 pb-20">
        <section className="rounded-[28px] border border-[color:var(--color-stroke)] bg-[color:var(--color-surface)] p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[color:var(--color-ink-muted)]">
            Simple workflow
          </p>
          <h1 className="mt-4 font-display text-3xl">Generate clean Amazon listing drafts with Gemini.</h1>
          <p className="mt-3 text-[color:var(--color-ink-muted)]">
            This project keeps things lightweight: enter a product, generate a draft, and reuse it across your catalog
            when you want.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              className="rounded-full bg-[color:var(--color-ink)] px-5 py-2 text-sm font-semibold text-white"
              href="/dashboard"
            >
              Start generating
            </Link>
            <Link
              className="rounded-full border border-[color:var(--color-stroke)] px-5 py-2 text-sm font-semibold text-[color:var(--color-ink)]"
              href="/dashboard"
            >
              View API-connected demo
            </Link>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          {[
            {
              title: "One master draft",
              text: "Generate a solid baseline listing with title, bullets, and image guidance.",
            },
            {
              title: "Edit locally",
              text: "Keep output simple and tweak copy as you test what works.",
            },
            {
              title: "No heavy setup",
              text: "Works with a single Gemini API key and local JSON storage.",
            },
            {
              title: "Reusable output",
              text: "Save drafts per project and build from there.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-2xl border border-[color:var(--color-stroke)] bg-[color:var(--color-surface)] p-5"
            >
              <p className="text-sm font-semibold">{item.title}</p>
              <p className="mt-2 text-sm text-[color:var(--color-ink-muted)]">{item.text}</p>
            </div>
          ))}
        </section>

        <section className="rounded-[28px] border border-[color:var(--color-stroke)] bg-[color:var(--color-surface)] p-6">
          <h2 className="font-display text-xl">How it works</h2>
          <ol className="mt-4 space-y-2 text-sm text-[color:var(--color-ink-muted)]">
            <li>1. Add product details and key features.</li>
            <li>2. Generate a listing draft with Gemini.</li>
            <li>3. Store drafts locally and reuse them.</li>
          </ol>
        </section>
      </main>
    </div>
  );
}
