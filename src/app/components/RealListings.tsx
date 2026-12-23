"use client";

import { useMemo, useState } from "react";
import { ALL_TYPES, compare, guessType, NORMS } from "@/lib/norms";
import type { ListingDraft } from "@/lib/types";

/** The draft's sizes next to the range of real Amazon listings of one product type. */
export default function RealListings({ draft, category }: { draft: ListingDraft; category: string }) {
  const guess = useMemo(() => guessType(category), [category]);
  const [chosen, setChosen] = useState<string | null>(null);
  const type = chosen ?? guess ?? ALL_TYPES;
  const result = compare(draft, type);
  return (
    <div className="space-y-2 border-t border-[color:var(--color-stroke)] pt-3">
      <h3 className="text-sm font-semibold">Compared with real listings</h3>
      <select className="field text-sm" aria-label="Product type to compare with" value={type} onChange={(e) => setChosen(e.target.value)}>
        {NORMS.map((n) => <option key={n.type} value={n.type}>{n.type}</option>)}
      </select>
      {!guess && !chosen ? <p className="text-xs text-muted">No product type matches “{category}”, so this compares with all of them. Pick a closer one if you see it.</p> : null}
      {result ? (
        <>
          <ul className="space-y-3">
            {result.rows.map((r) => {
              const end = Math.max(r.high * 1.35, r.value * 1.05, 1);
              const pos = (n: number) => `${Math.min(100, (100 * n) / end)}%`;
              return (
                <li key={r.metric} className="text-xs">
                  <div className="flex justify-between gap-2">
                    <span>{r.label}</span>
                    <span className={`tabular-nums ${r.verdict === "typical" ? "text-muted" : "font-semibold text-amber-800"}`}>
                      {r.value}{r.verdict === "low" ? " · less than most" : r.verdict === "high" ? " · more than most" : ""}
                    </span>
                  </div>
                  <div className="relative mt-1 h-2 rounded-full bg-[color:var(--color-surface-muted)]" aria-hidden>
                    <span className="absolute inset-y-0 rounded-full bg-emerald-300" style={{ left: pos(r.low), right: `calc(100% - ${pos(r.high)})`, minWidth: 4 }} />
                    <span className="absolute -inset-y-0.5 w-1 rounded bg-black" style={{ left: pos(r.value) }} />
                  </div>
                  <p className="mt-0.5 text-muted">8 in 10 are {r.low} to {r.high}, middle {r.mid}</p>
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] text-muted">{result.listings} US listings, mostly Amazon&apos;s own brands, from 2023 or earlier. Typical doesn&apos;t mean better. Data: ABO, © Amazon.com, CC BY 4.0.</p>
        </>
      ) : null}
    </div>
  );
}
