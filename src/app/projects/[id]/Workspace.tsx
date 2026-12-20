"use client";

import { Fragment, useMemo, useState } from "react";
import { composeVariants } from "@/lib/catalog";
import { byteLength, LIMITS, lintDraft } from "@/lib/lint";
import type { ProjectView } from "@/lib/service";
import type { Brief, Finding, ListingDraft } from "@/lib/types";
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

function Counter({ n, max, unit = "chars", soft }: { n: number; max: number; unit?: string; soft?: number }) {
  const color = n > max ? "text-red-700 font-semibold" : soft && n > soft ? "text-amber-700" : "text-muted";
  return <span className={`text-xs tabular-nums ${color}`}>{n}/{max} {unit}</span>;
}

export default function Workspace({ initial }: { initial: ProjectView }) {
  const [view, setView] = useState(initial);
  const { project } = view;
  const [brief, setBrief] = useState<BriefForm>(toForm(initial.master?.brief, project.category));
  const [draft, setDraft] = useState<ListingDraft | null>(initial.master?.draft ?? null);
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const saved = view.master?.draft ?? null;
  const dirty = draft != null && JSON.stringify(draft) !== JSON.stringify(saved);
  const findings = useMemo(() => (draft ? lintDraft(draft, { brand: project.brand }) : []), [draft, project.brand]);
  const variants = useMemo(
    () => (draft ? composeVariants(draft, view.skus, project.brand) : []),
    [draft, view.skus, project.brand]
  );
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
    const next = await api<ProjectView>(`/api/projects/${project.id}`);
    setView(next);
    return next;
  };

  const generate = () =>
    run("generate", async () => {
      if (dirty && !confirm("Generating replaces your unsaved edits. Continue?")) return;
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
      const res = await api<{ initialFindings: Finding[]; findings: Finding[]; master: { draft: ListingDraft; meta: { repairs: number } } }>(
        `/api/projects/${project.id}/generate`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      );
      const before = res.initialFindings.filter((f) => f.severity === "error").length;
      const after = res.findings.filter((f) => f.severity === "error").length;
      setDraft(res.master.draft);
      await reload();
      setNotice(
        before > after
          ? `Draft generated. ${before - after} rule error${before - after > 1 ? "s" : ""} in the first draft were fixed automatically${res.master.meta.repairs ? " (one repair pass)" : ""}.`
          : "Draft generated."
      );
    });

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

  const importCsv = () =>
    run("import", async () => {
      const res = await api<{ count: number }>(`/api/projects/${project.id}/skus`, {
        method: "PUT",
        headers: { "Content-Type": "text/csv" },
        body: csv,
      });
      await reload();
      setCsv("");
      setNotice(`Imported ${res.count} SKUs.`);
    });

  const set = (patch: Partial<ListingDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const variantErrors = variants.filter((v) => v.findings.some((f) => f.severity === "error")).length;

  return (
    <div className="flex flex-col gap-6">
      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {notice ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}

      {/* 1. Brief */}
      <section className="card p-6">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-xl">1 · Brief</h2>
          <span className="text-xs text-muted">Only these facts go into the listing.</span>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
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
        </div>
        <div className="mt-4 flex justify-end">
          <button className="btn-primary" disabled={!!busy || !brief.productName.trim() || !lines(brief.features).length} onClick={generate}>
            {busy === "generate" ? "Generating…" : saved ? "Regenerate master" : "Generate master listing"}
          </button>
        </div>
      </section>

      {/* 2. Master */}
      <section className="card p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl">2 · Master listing</h2>
          {view.master ? (
            <span className="text-xs text-muted">
              v{view.master.id} · {view.master.origin} · {view.master.meta.provider}/{view.master.meta.model}
              {dirty ? " · unsaved edits" : ""}
            </span>
          ) : null}
        </div>
        {!draft ? (
          <p className="mt-4 text-sm text-muted">Fill in the brief and generate. The draft is checked against Amazon&apos;s listing rules as you edit.</p>
        ) : (
          <div className="mt-4 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <div className="space-y-4">
              <label className="block">
                <span className="label flex justify-between">Title <Counter n={draft.title.length} max={LIMITS.titleMaxChars} soft={LIMITS.titleRecommendedChars} /></span>
                <textarea className={`field min-h-16 ${fieldHas("title") ? "field-error" : ""}`} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
              </label>
              {Array.from({ length: LIMITS.bulletCount }, (_, i) => (
                <label key={i} className="block">
                  <span className="label flex justify-between">Bullet {i + 1} <Counter n={(draft.bullets[i] ?? "").length} max={LIMITS.bulletMaxChars} /></span>
                  <textarea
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
                <textarea className={`field min-h-28 ${fieldHas("description") ? "field-error" : ""}`} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
              </label>
              <label className="block">
                <span className="label flex justify-between">Search terms (backend) <Counter n={byteLength(draft.searchTerms)} max={LIMITS.searchTermsMaxBytes} unit="bytes" /></span>
                <textarea className={`field min-h-16 font-mono text-xs ${fieldHas("searchTerms") ? "field-error" : ""}`} value={draft.searchTerms} onChange={(e) => set({ searchTerms: e.target.value })} />
              </label>
              {draft.imageGuidance.length ? (
                <div>
                  <span className="label">Image shot list</span>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                    {draft.imageGuidance.map((g, i) => <li key={i}>{g}</li>)}
                  </ol>
                </div>
              ) : null}
            </div>
            <aside className="space-y-3 lg:sticky lg:top-6 lg:self-start">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Rule check</h3>
                <StatusChip findings={findings} />
              </div>
              <Findings findings={findings} empty="Meets every rule Relistify checks." />
              <div className="flex gap-2 pt-2">
                <button className="btn-primary" disabled={!dirty || !!busy} onClick={save}>{busy === "save" ? "Saving…" : "Save edits"}</button>
                <button className="btn" disabled={!dirty || !!busy} onClick={() => setDraft(saved)}>Discard</button>
              </div>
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
          <textarea className="field min-h-28 font-mono text-xs" value={csv} placeholder={SAMPLE_CSV} onChange={(e) => setCsv(e.target.value)} />
          <div className="flex flex-col gap-2">
            <label className="btn cursor-pointer text-center">
              Choose file
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setCsv(await file.text());
                e.target.value = "";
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
              <a className="btn-primary" href={`/api/projects/${project.id}/export`}>Export CSV</a>
            )
          ) : null}
        </div>
        {variants.length ? (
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
                    <tr className="cursor-pointer border-t border-[color:var(--color-stroke)] bg-white hover:bg-[color:var(--color-cream)]"
                      onClick={() => setOpen(open === v.sku ? null : v.sku)}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{v.sku}</td>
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
        ) : null}
      </section>
    </div>
  );
}
