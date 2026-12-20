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
      <input name="name" required maxLength={120} placeholder="Project, e.g. Steel bottles 2027" className="field" />
      <input name="brand" required maxLength={120} placeholder="Brand" className="field" />
      <input name="category" required maxLength={120} placeholder="Category" className="field" />
      <button disabled={busy} className="btn-primary">{busy ? "Creating…" : "Create"}</button>
      {error ? <p className="text-sm text-red-700 sm:col-span-4">{error}</p> : null}
    </form>
  );
}
