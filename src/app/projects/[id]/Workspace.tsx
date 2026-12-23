"use client";

import Link from "next/link";
import { Fragment, memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { composeVariants } from "@/lib/catalog";
import { decodeCsv } from "@/lib/csv";
import { byteLength, LIMITS, lintDraft } from "@/lib/lint";
import type { PipelineResult, Stage } from "@/lib/pipeline";
import type { ProjectView } from "@/lib/service";
import type { Brief, Finding, ListingDraft, MasterRecord, Variant } from "@/lib/types";
import ProviderBadge from "@/app/components/ProviderBadge";
import RealListings from "@/app/components/RealListings";
import Findings, { StatusChip } from "@/app/components/Findings";

const SAMPLE_CSV = `sku,Color,Size
AS-500-BLK,Matte Black,500 ml
AS-750-BLK,Matte Black,750 ml
AS-750-SGE,Sage Green,750 ml
AS-1L-OCN,Ocean Blue,1 L`;

type BriefForm = { productName: string; category: string; features: string; targetAudience: string; tone: string; differentiators: string };

const toForm = (b: Brief | undefined, category: string): BriefForm => ({
  productName: b?.productName ?? "",
  category: b?.category ?? category,
  features: b?.features.join("\n") ?? "",
  targetAudience: b?.targetAudience ?? "",
  tone: b?.tone ?? "",
  differentiators: b?.differentiators?.join("\n") ?? "",
});

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

type Generated = Pick<PipelineResult, "findings" | "initialFindings" | "repairError"> & { master: MasterRecord };

/** Starts a generation and follows its event stream (see the generate route). */
async function streamGenerate(url: string, body: unknown, signal: AbortSignal, onStage: (stage: Stage) => void): Promise<Generated> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error("The server closed the connection before the listing was finished. Is Relistify still running?");
    buffer += value;
    const complete = buffer.split("\n");
    buffer = complete.pop()!;
    for (const line of complete) {
      if (!line) continue;
      const event = JSON.parse(line) as { stage?: Stage; result?: Generated; error?: string };
      if (event.error) throw new Error(event.error);
      if (event.stage) onStage(event.stage);
      if (event.result) return event.result;
    }
  }
}

const savedAt = (m: MasterRecord) => `${m.createdAt.slice(0, 16).replace("T", " ")} UTC`;

/** What is happening and for how long; a local model can take minutes. */
function Progress({ stage, onCancel }: { stage: Stage; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
      <span role="status">{stage === "repairing" ? "Fixing rule errors in the draft…" : "Writing the listing…"}</span>
      <span aria-hidden className="tabular-nums text-muted">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
      {seconds >= 20 ? <span className="text-xs text-muted">Local models can take a few minutes, longer on the first run.</span> : null}
      <button type="button" className="btn" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function Counter({ n, max, unit = "chars", soft }: { n: number; max: number; unit?: string; soft?: number }) {
  const color = n > max ? "text-red-700 font-semibold" : soft && n > soft ? "text-amber-700" : "text-muted";
  return <span className={`text-xs tabular-nums ${color}`}>{n}/{max} {unit}</span>;
}

/** Per-SKU results. Memoised: it can hold 2,000 rows and most renders don't touch it. */
const VariantTable = memo(function VariantTable({ variants }: { variants: Variant[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[color:var(--color-stroke)]">
      <table className="w-full text-sm">
        <thead className="bg-[color:var(--color-surface-muted)] text-left text-xs uppercase tracking-[0.12em] text-muted">
          <tr>
            <th className="px-3 py-2">SKU</th>
            <th className="px-3 py-2">Title</th>
            <th className="px-3 py-2 text-right">Length</th>
            <th className="px-3 py-2">Status</th>
          </tr>
        </thead>
        <tbody>
          {variants.map((v) => (
            <Fragment key={v.sku}>
              <tr className="border-t border-[color:var(--color-stroke)] bg-white hover:bg-[color:var(--color-cream)]">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                  <button type="button" className="underline-offset-2 hover:underline" aria-expanded={open === v.sku}
                    onClick={() => setOpen(open === v.sku ? null : v.sku)}>
                    <span aria-hidden>{open === v.sku ? "▾" : "▸"}</span> {v.sku}
                  </button>
                </td>
                <td className="px-3 py-2">{v.draft.title}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${v.draft.title.length > LIMITS.titleMaxChars ? "font-semibold text-red-700" : "text-muted"}`}>{v.draft.title.length}</td>
                <td className="px-3 py-2"><StatusChip findings={v.findings} /></td>
              </tr>
              {open === v.sku ? (
                <tr className="bg-[color:var(--color-cream)]">
                  <td colSpan={4} className="px-3 py-3">
                    <p className="mb-2 text-xs text-muted">
                      {Object.entries(v.attributes).map(([k, val]) => `${k}: ${val}`).join(" · ") || "No attributes"} · search terms {byteLength(v.draft.searchTerms)} bytes
                    </p>
                    <Findings findings={v.findings} />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
});

export default function Workspace({ initial }: { initial: ProjectView }) {
  const [view, setView] = useState(initial);
  const { project } = view;
  const [brief, setBrief] = useState<BriefForm>(toForm(initial.master?.brief, project.category));
  const [draft, setDraft] = useState<ListingDraft | null>(initial.master?.draft ?? null);
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("writing");
  const [history, setHistory] = useState<MasterRecord[] | null>(null);
  const generation = useRef<AbortController | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  const generating = busy === "generate";

  const saved = view.master?.draft ?? null;
  const dirty = draft != null && JSON.stringify(draft) !== JSON.stringify(saved);
  const findings = useMemo(() => (draft ? lintDraft(draft, { brand: project.brand }) : []), [draft, project.brand]);
  // Up to 2,000 listings are re-checked per edit; deferring keeps typing smooth.
  const settledDraft = useDeferredValue(draft);
  const variants = useMemo(
    () => (settledDraft ? composeVariants(settledDraft, view.skus, project.brand) : []),
    [settledDraft, view.skus, project.brand]
  );

  const briefDirty = JSON.stringify(brief) !== JSON.stringify(toForm(view.master?.brief, project.category));
  const unsaved = dirty || generating || briefDirty || !!csv.trim();
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // Leaving the page ends its generation; otherwise it would run on, unseen, with no way to cancel.
  useEffect(() => () => generation.current?.abort(), []);

  // Messages sit at the top; bring them into view when the button was further down.
  useEffect(() => {
    if (error || notice) messages.current?.scrollIntoView({ block: "nearest" });
  }, [error, notice]);
  const fieldHas = (field: Finding["field"], index?: number) =>
    findings.some((f) => f.severity === "error" && f.field === field && (index == null || f.index === index));

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const reload = async () => {
    setHistory(null);
    setView(await api<ProjectView>(`/api/projects/${project.id}`));
  };

  const generate = () => {
    if (dirty && !confirm("Generating replaces your unsaved edits. Continue?")) return;
    const controller = new AbortController();
    generation.current = controller;
    setStage("writing");
    return run("generate", async () => {
      const body = {
        brief: {
          productName: brief.productName,
          category: brief.category,
          features: lines(brief.features),
          targetAudience: brief.targetAudience || undefined,
          tone: brief.tone || undefined,
          differentiators: lines(brief.differentiators),
        },
      };
      let res: Generated;
      try {
        res = await streamGenerate(`/api/projects/${project.id}/generate`, body, controller.signal, setStage);
      } catch (e) {
        if (!controller.signal.aborted) throw e;
        setNotice("Generation cancelled.");
        return;
      }
      const before = res.initialFindings.filter((f) => f.severity === "error").length;
      const after = res.findings.filter((f) => f.severity === "error").length;
      setDraft(res.master.draft);
      setBrief(toForm(res.master.brief, project.category));
      await reload();
      const fixed = before - after;
      setNotice(
        [
          "Draft generated and saved.",
          fixed > 0 ? `${fixed} rule error${fixed > 1 ? "s" : ""} in the first draft ${fixed > 1 ? "were" : "was"} fixed automatically.` : "",
          after ? `${after} rule error${after > 1 ? "s" : ""} left for you to fix below.` : "",
          res.repairError ? `The automatic repair pass failed: ${res.repairError}` : "",
        ].filter(Boolean).join(" ")
      );
    });
  };

  const showHistory = () =>
    run("history", async () => {
      const res = await api<{ history: MasterRecord[] }>(`/api/projects/${project.id}/master`);
      setHistory(res.history);
    });

  const restore = (m: MasterRecord) => {
    if (dirty && !confirm("Loading this version replaces your unsaved edits. Continue?")) return;
    setDraft(m.draft);
    setError(null);
    setNotice(`Loaded the version from ${savedAt(m)}. Save edits to make it current.`);
  };

  const save = () =>
    run("save", async () => {
      await api(`/api/projects/${project.id}/master`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft }),
      });
      await reload();
      setNotice("Edits saved as a new version.");
    });

  const importCsv = () => {
    const n = view.skus.length;
    if (n && !confirm(`This replaces the ${n} SKU${n > 1 ? "s" : ""} in the catalog. Continue?`)) return;
    return run("import", async () => {
      const res = await api<{ count: number }>(`/api/projects/${project.id}/skus`, {
        method: "PUT",
        headers: { "Content-Type": "text/csv" },
        body: csv,
      });
      await reload();
      setCsv("");
      setNotice(`Imported ${res.count} SKU${res.count === 1 ? "" : "s"}.`);
    });
  };

  const set = (patch: Partial<ListingDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const briefReady = !!brief.productName.trim() && !!brief.category.trim() && lines(brief.features).length > 0;
  const bulletRows = Math.max(LIMITS.bulletCount, draft?.bullets.length ?? 0);
  const variantErrors = variants.filter((v) => v.findings.some((f) => f.severity === "error")).length;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            href="/projects"
            className="text-xs uppercase tracking-[0.3em] text-muted"
            onNavigate={(e) => {
              // beforeunload doesn't fire for in-app navigation.
              const question = generating ? "Leaving stops the generation. Leave anyway?" : "You have unsaved changes. Leave anyway?";
              if (unsaved && !confirm(question)) e.preventDefault();
            }}
          >
            ← Projects
          </Link>
          <h1 className="font-display text-3xl">{project.name}</h1>
          <p className="text-sm text-muted">
            {project.brand} · {project.category}
          </p>
        </div>
        <ProviderBadge />
      </header>
      <div ref={messages} className="scroll-mt-4 empty:hidden">
      {error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {notice ? <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      </div>

      {/* 1. Brief */}
      <section className="card p-6">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl">1 · Brief</h2>
          <span className="text-xs text-muted">Only these facts go into the listing.</span>
        </div>
        <fieldset disabled={generating} className="mt-4 grid gap-4 md:grid-cols-2">
          <legend className="sr-only">Product brief</legend>
          <label>
            <span className="label">Product</span>
            <input className="field" value={brief.productName} maxLength={300} placeholder="Insulated Steel Water Bottle"
              onChange={(e) => setBrief({ ...brief, productName: e.target.value })} />
          </label>
          <label>
            <span className="label">Category</span>
            <input className="field" value={brief.category} maxLength={300}
              onChange={(e) => setBrief({ ...brief, category: e.target.value })} />
          </label>
          <label>
            <span className="label">Key features (one per line)</span>
            <textarea className="field min-h-28" value={brief.features}
              placeholder={"double-wall vacuum insulation keeps drinks cold 24 hours\nleak-proof flip lid"}
              onChange={(e) => setBrief({ ...brief, features: e.target.value })} />
          </label>
          <label>
            <span className="label">Differentiators (one per line)</span>
            <textarea className="field min-h-28" value={brief.differentiators}
              onChange={(e) => setBrief({ ...brief, differentiators: e.target.value })} />
          </label>
          <label>
            <span className="label">Target audience</span>
            <input className="field" value={brief.targetAudience} maxLength={300}
              onChange={(e) => setBrief({ ...brief, targetAudience: e.target.value })} />
          </label>
          <label>
            <span className="label">Tone</span>
            <input className="field" value={brief.tone} maxLength={300} placeholder="clear and confident"
              onChange={(e) => setBrief({ ...brief, tone: e.target.value })} />
          </label>
        </fieldset>
        <div className="mt-4 flex items-center justify-end gap-3">
          {generating ? (
            <Progress stage={stage} onCancel={() => generation.current?.abort()} />
          ) : (
            <>
              {!briefReady ? <span className="text-xs text-muted">Needs a product, a category and at least one feature.</span> : null}
              <button className="btn-primary" disabled={!!busy || !briefReady} onClick={generate}>
                {saved ? "Regenerate master" : "Generate master listing"}
              </button>
            </>
          )}
        </div>
      </section>

      {/* 2. Master */}
      <section className="card p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl">2 · Master listing</h2>
          {view.master ? (
            <span className="text-xs text-muted">
              {view.master.origin} {savedAt(view.master)} · {view.master.meta.provider}/{view.master.meta.model}
              {dirty ? " · unsaved edits" : ""}
            </span>
          ) : null}
        </div>
        {!draft ? (
          <p className="mt-4 text-sm text-muted">Fill in the brief and generate. The draft is checked against Amazon&apos;s listing rules as you edit.</p>
        ) : (
          <div className="mt-4 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <fieldset disabled={generating} className="min-w-0 space-y-4">
              <legend className="sr-only">Master listing</legend>
              <label className="block">
                <span className="label flex justify-between">Title <Counter n={draft.title.length} max={LIMITS.titleMaxChars} soft={LIMITS.titleRecommendedChars} /></span>
                <textarea aria-invalid={fieldHas("title")} className={`field min-h-16 ${fieldHas("title") ? "field-error" : ""}`} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
              </label>
              {Array.from({ length: bulletRows }, (_, i) => (
                <label key={i} className="block">
                  <span className="label flex justify-between">Bullet {i + 1} <Counter n={(draft.bullets[i] ?? "").length} max={LIMITS.bulletMaxChars} /></span>
                  <textarea
                    aria-invalid={fieldHas("bullets", i)}
                    className={`field min-h-16 ${fieldHas("bullets", i) ? "field-error" : ""}`}
                    value={draft.bullets[i] ?? ""}
                    onChange={(e) => {
                      const bullets = Array.from({ length: Math.max(LIMITS.bulletCount, draft.bullets.length) }, (_, j) => draft.bullets[j] ?? "");
                      bullets[i] = e.target.value;
                      set({ bullets: bullets.filter((b, j) => b || j < LIMITS.bulletCount) });
                    }}
                  />
                </label>
              ))}
              <label className="block">
                <span className="label flex justify-between">Description <Counter n={draft.description.length} max={LIMITS.descriptionMaxChars} /></span>
                <textarea aria-invalid={fieldHas("description")} className={`field min-h-28 ${fieldHas("description") ? "field-error" : ""}`} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
              </label>
              <label className="block">
                <span className="label flex justify-between">Search terms (backend) <Counter n={byteLength(draft.searchTerms)} max={LIMITS.searchTermsMaxBytes} unit="bytes" /></span>
                <textarea aria-invalid={fieldHas("searchTerms")} className={`field min-h-16 font-mono text-xs ${fieldHas("searchTerms") ? "field-error" : ""}`} value={draft.searchTerms} onChange={(e) => set({ searchTerms: e.target.value })} />
              </label>
              {draft.imageGuidance.length ? (
                <div>
                  <span className="label">Image shot list</span>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                    {draft.imageGuidance.map((g, i) => <li key={i}>{g}</li>)}
                  </ol>
                </div>
              ) : null}
            </fieldset>
            <aside className="space-y-3 lg:sticky lg:top-6 lg:self-start">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Rule check</h3>
                <StatusChip findings={findings} />
              </div>
              <Findings findings={findings} empty="Meets every rule Relistify checks." />
              <RealListings draft={draft} category={project.category} />
              <div className="flex gap-2 pt-2">
                <button className="btn-primary" disabled={!dirty || !!busy} onClick={save}>{busy === "save" ? "Saving…" : "Save edits"}</button>
                <button className="btn" disabled={!dirty || !!busy} onClick={() => setDraft(saved)}>Discard</button>
              </div>
              {history ? (
                <div>
                  <h3 className="text-sm font-semibold">Earlier versions</h3>
                  <ul className="mt-1 max-h-60 space-y-1 overflow-y-auto text-xs">
                    {history.map((m, i) => (
                      <li key={m.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate" title={m.draft.title}>
                          <span className="text-muted">{savedAt(m)} · {m.origin}{i === 0 ? " · current" : ""}</span>
                          <br />
                          {m.draft.title}
                        </span>
                        {i > 0 ? (
                          <button type="button" className="shrink-0 font-semibold underline" disabled={!!busy}
                            aria-label={`Load the version from ${savedAt(m)}`} onClick={() => restore(m)}>Load</button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <button type="button" className="text-xs font-semibold underline" disabled={!!busy} onClick={showHistory}>
                  Earlier versions
                </button>
              )}
            </aside>
          </div>
        )}
      </section>

      {/* 3. Catalog */}
      <section className="card p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl">3 · SKU catalog</h2>
          <span className="text-xs text-muted">{view.skus.length} SKUs · CSV with a sku column; every other column is a variant attribute</span>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <textarea aria-label="Catalog CSV" className="field min-h-28 font-mono text-xs" value={csv} placeholder={SAMPLE_CSV} onChange={(e) => setCsv(e.target.value)} />
          <div className="flex flex-col gap-2">
            <label className="btn cursor-pointer text-center">
              Choose file
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) setCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
              }} />
            </label>
            <button className="btn" onClick={() => setCsv(SAMPLE_CSV)}>Use sample</button>
            <button className="btn-primary" disabled={!csv.trim() || !!busy} onClick={importCsv}>
              {busy === "import" ? "Importing…" : "Replace catalog"}
            </button>
          </div>
        </div>
      </section>

      {/* 4. Variants */}
      <section className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl">4 · Listings per SKU</h2>
            <p className="text-xs text-muted">
              {variants.length
                ? `${variants.length - variantErrors} of ${variants.length} ready to upload${dirty ? " · previewing unsaved edits" : ""}`
                : "Generate a master and import a catalog to see per-SKU listings."}
            </p>
          </div>
          {variants.length && saved ? (
            dirty ? (
              <span className="text-xs text-amber-800">Save edits to export them</span>
            ) : (
              <a className="btn-primary" href={`/api/projects/${project.id}/export`} download>Export CSV</a>
            )
          ) : null}
        </div>
        {variants.length ? (
          <VariantTable variants={variants} />
        ) : null}
      </section>
    </div>
  );
}
