import type { Finding } from "@/lib/types";

const tone = {
  error: "border-red-200 bg-red-50 text-red-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  info: "border-sky-200 bg-sky-50 text-sky-900",
} as const;

export function where(f: Finding) {
  const field = { title: "Title", bullets: "Bullet", description: "Description", searchTerms: "Search terms", imageGuidance: "Images" }[f.field];
  return f.index != null ? `${field} ${f.index + 1}` : field;
}

export function StatusChip({ findings }: { findings: Finding[] }) {
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  if (errors) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">{errors} error{errors > 1 ? "s" : ""}</span>;
  if (warnings) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{warnings} warning{warnings > 1 ? "s" : ""}</span>;
  return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">Ready</span>;
}

export default function Findings({ findings, empty = "No issues found." }: { findings: Finding[]; empty?: string }) {
  if (!findings.length) {
    return <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{empty}</p>;
  }
  return (
    <ul className="space-y-2">
      {findings.map((f, i) => (
        <li key={`${f.rule}-${f.field}-${f.index}-${i}`} className={`rounded-xl border px-3 py-2 text-sm ${tone[f.severity]}`}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{where(f)}</span>
            <span className="font-mono text-[11px] opacity-70">{f.rule}</span>
          </div>
          <p>
            {f.message}
            {f.match && f.match.length < 60 ? <span className="ml-1 font-mono text-xs opacity-80">“{f.match}”</span> : null}
          </p>
        </li>
      ))}
    </ul>
  );
}
