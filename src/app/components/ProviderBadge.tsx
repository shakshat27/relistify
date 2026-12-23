"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProviderStatus } from "@/lib/types";

const pill = "rounded-full px-3 py-1 text-xs font-semibold";

/**
 * Which model writes the listings and whether it can run right now. Checked
 * from the browser, so a slow or missing Ollama never holds up the page, and
 * again whenever the window regains focus (after starting Ollama, say).
 */
export default function ProviderBadge() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/status");
      if (!res.ok) throw new Error();
      setStatus(await res.json());
    } catch {
      setStatus({ provider: null, model: null, state: "error", message: "The Relistify server is not answering. Is it still running?" });
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(check, 0);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(first);
      window.removeEventListener("focus", check);
    };
  }, [check]);

  return (
    <div role="status" className="flex max-w-md flex-col items-end gap-1 text-right">
      {!status ? (
        <span className={`${pill} bg-slate-100 text-slate-700`}>Checking the model…</span>
      ) : status.provider === "fake" ? (
        <span className={`${pill} bg-amber-100 text-amber-900`}>Offline demo provider: no AI model</span>
      ) : status.state === "ready" ? (
        <span title={status.host} className={`${pill} bg-emerald-100 text-emerald-800`}>Ollama · {status.model} · ready</span>
      ) : (
        <>
          <span className={`${pill} bg-red-100 text-red-800`}>
            {status.provider ? `Ollama · ${status.model} · ${status.state === "unreachable" ? "not reachable" : status.state === "model-missing" ? "not installed" : "unavailable"}` : "Model not available"}
          </span>
          <span className="text-xs text-red-800">
            {status.message}{" "}
            <button type="button" className="font-semibold underline" onClick={check}>Check again</button>
          </span>
        </>
      )}
    </div>
  );
}
