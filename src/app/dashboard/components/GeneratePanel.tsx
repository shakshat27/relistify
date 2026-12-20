"use client";

import { useMemo, useState } from "react";

type DraftResponse = {
  draft: {
    title: string;
    bullets: string[];
    description: string;
    imageGuidance: string[];
    modules: Array<{ title: string; body: string }>;
  };
  project?: { id: string } | null;
  error?: string;
};

const tones = ["Neutral", "Friendly", "Direct", "Minimal"];
const pricePositions = ["Entry", "Mid", "Premium"];

export default function GeneratePanel() {
  const [productName, setProductName] = useState("");
  const [category, setCategory] = useState("");
  const [features, setFeatures] = useState("");
  const [audience, setAudience] = useState("");
  const [tone, setTone] = useState(tones[0]);
  const [pricePosition, setPricePosition] = useState(pricePositions[1]);
  const [useMock, setUseMock] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftResponse["draft"] | null>(null);

  const featureList = useMemo(
    () =>
      features
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean),
    [features]
  );

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName,
          category,
          features: featureList,
          targetAudience: audience,
          tone,
          pricePosition,
          allowMock: useMock,
        }),
      });

      const data = (await response.json()) as DraftResponse;
      if (!response.ok) {
        throw new Error(data.error ?? "Generation failed");
      }

      setDraft(data.draft);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section className="rounded-[28px] border border-[color:var(--color-stroke)] bg-[color:var(--color-surface)] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-[color:var(--color-ink-muted)]">
            Generator
          </p>
          <h2 className="font-display text-xl">Generate a listing draft</h2>
        </div>
        <label className="flex items-center gap-2 text-xs text-[color:var(--color-ink-muted)]">
          <input
            type="checkbox"
            checked={useMock}
            onChange={(event) => setUseMock(event.target.checked)}
            className="h-4 w-4 accent-[color:var(--color-accent)]"
          />
          Use mock data when no API key is set
        </label>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <label className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
              Product name
            </label>
            <input
              value={productName}
              onChange={(event) => setProductName(event.target.value)}
              placeholder="Everyday travel mug"
              className="rounded-2xl border border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
              Category
            </label>
            <input
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="Kitchen"
              className="rounded-2xl border border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
              Key features (one per line)
            </label>
            <textarea
              value={features}
              onChange={(event) => setFeatures(event.target.value)}
              rows={4}
              placeholder="Feature 1\nFeature 2\nFeature 3"
              className="rounded-2xl border border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
              Target audience
            </label>
            <input
              value={audience}
              onChange={(event) => setAudience(event.target.value)}
              placeholder="Busy commuters"
              className="rounded-2xl border border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <label className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                Tone
              </label>
              <select
                value={tone}
                onChange={(event) => setTone(event.target.value)}
                className="rounded-2xl border border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
              >
                {tones.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <label className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                Price position
              </label>
              <select
                value={pricePosition}
                onChange={(event) => setPricePosition(event.target.value)}
                className="rounded-2xl border border-[color:var(--color-stroke)] bg-white px-4 py-3 text-sm"
              >
                {pricePositions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="rounded-full bg-[color:var(--color-ink)] px-6 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? "Generating..." : "Generate draft"}
          </button>
          {error ? (
            <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </p>
          ) : null}
        </form>

        <div className="rounded-2xl border border-[color:var(--color-stroke)] bg-white/70 p-5">
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
            Draft preview
          </p>
          {draft ? (
            <div className="mt-4 space-y-4 text-sm">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                  Title
                </p>
                <p className="font-semibold">{draft.title}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                  Bullets
                </p>
                <ul className="mt-2 space-y-2">
                  {draft.bullets.map((bullet, index) => (
                    <li key={`${bullet}-${index}`} className="text-[color:var(--color-ink-muted)]">
                      {bullet}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                  Description
                </p>
                <p className="text-[color:var(--color-ink-muted)]">{draft.description}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                  Image guidance
                </p>
                <ul className="mt-2 space-y-2">
                  {draft.imageGuidance.map((item, index) => (
                    <li key={`${item}-${index}`} className="text-[color:var(--color-ink-muted)]">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--color-ink-muted)]">
                  Modules
                </p>
                <div className="mt-2 space-y-2">
                  {draft.modules.map((module, index) => (
                    <div key={`${module.title}-${index}`}>
                      <p className="font-semibold">{module.title}</p>
                      <p className="text-[color:var(--color-ink-muted)]">{module.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-dashed border-[color:var(--color-stroke)] px-4 py-6 text-center text-xs text-[color:var(--color-ink-muted)]">
              Generate a draft to preview the AI output here.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
