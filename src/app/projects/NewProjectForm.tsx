"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function NewProjectForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form)),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create project");
      router.push(`/projects/${data.project.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-[1.3fr_1fr_1fr_auto]">
      <label>
        <span className="label">Project</span>
        <input name="name" required maxLength={120} placeholder="Steel bottles 2027" className="field" />
      </label>
      <label>
        <span className="label">Brand</span>
        <input name="brand" required maxLength={120} placeholder="AuraSip" className="field" />
      </label>
      <label>
        <span className="label">Category</span>
        <input name="category" required maxLength={120} placeholder="Water Bottles" className="field" />
      </label>
      <button disabled={busy} className="btn-primary self-end">{busy ? "Creating…" : "Create"}</button>
      {error ? <p role="alert" className="text-sm text-red-700 sm:col-span-4">{error}</p> : null}
    </form>
  );
}
