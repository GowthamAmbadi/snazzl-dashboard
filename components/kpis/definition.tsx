import type { Kpi } from "@/lib/kpi";

/** The written definition, shown next to every KPI. */
export function KpiDefinition({ kpi, compact }: { kpi: Pick<Kpi, "what_is_counted" | "formula" | "period_definition">; compact?: boolean }) {
  if (compact) {
    return (
      <p className="mt-1 text-xs leading-relaxed text-slate-500">
        <span className="font-medium text-slate-600">Counts:</span> {kpi.what_is_counted}
        <span className="mx-1.5 text-slate-300">·</span>
        <span className="font-medium text-slate-600">Formula:</span> {kpi.formula}
        <span className="mx-1.5 text-slate-300">·</span>
        <span className="font-medium text-slate-600">Period:</span> {kpi.period_definition}
      </p>
    );
  }
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-3">
      <div><dt className="text-xs font-medium text-slate-500">What is counted</dt><dd className="mt-0.5 text-slate-800">{kpi.what_is_counted}</dd></div>
      <div><dt className="text-xs font-medium text-slate-500">Formula</dt><dd className="mt-0.5 text-slate-800">{kpi.formula}</dd></div>
      <div><dt className="text-xs font-medium text-slate-500">Period</dt><dd className="mt-0.5 text-slate-800">{kpi.period_definition}</dd></div>
    </dl>
  );
}
