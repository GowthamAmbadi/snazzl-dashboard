"use client";
import { useState } from "react";
import { saveWeeklyTargets } from "@/app/(app)/kpis/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { cn } from "@/components/ui/cn";

export interface GridMetric { id: string; label: string; default_target: number }
export interface GridRow { user_id: string; name: string; cells: Record<string, { target: number; isDefault: boolean; actual: number }> }

/** Heads' view: actual vs target per person; targets editable in place (blank = default). */
export function TargetsGrid({ week, metrics, rows }: { week: string; metrics: GridMetric[]; rows: GridRow[] }) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const r of rows) for (const m of metrics) {
      const c = r.cells[m.id];
      v[`${r.user_id}:${m.id}`] = c && !c.isDefault ? String(c.target) : "";
    }
    return v;
  });
  const cells = rows.flatMap((r) => metrics.map((m) => ({
    user_id: r.user_id, metric_id: m.id, target: values[`${r.user_id}:${m.id}`] ?? "", default_target: m.default_target,
  })));

  return (
    <ActionForm action={saveWeeklyTargets}>
      <input type="hidden" name="week_start" value={week} />
      <input type="hidden" name="cells" value={JSON.stringify(cells)} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
              <th className="px-5 py-2.5 font-medium">Person</th>
              {metrics.map((m) => <th key={m.id} className="px-3 py-2.5 font-medium">{m.label}<span className="block font-normal text-slate-400">default {m.default_target}</span></th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {rows.map((r) => (
              <tr key={r.user_id}>
                <td className="px-5 py-2.5 text-slate-800">{r.name}</td>
                {metrics.map((m) => {
                  const c = r.cells[m.id];
                  const key = `${r.user_id}:${m.id}`;
                  const target = values[key] === "" ? m.default_target : Number(values[key]);
                  const pct = target > 0 ? Math.round(((c?.actual ?? 0) / target) * 100) : 100;
                  return (
                    <td key={m.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className={cn("w-10 text-right font-medium tabular-nums", pct >= 100 ? "text-emerald-700" : "text-slate-900")}>{c?.actual ?? 0}</span>
                        <span className="text-slate-400">/</span>
                        <input aria-label={`${r.name} ${m.label} target`} inputMode="numeric" value={values[key]} placeholder={String(m.default_target)}
                          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value.replace(/[^0-9]/g, "") }))}
                          className="h-8 w-16 rounded-md border border-slate-200 px-2 text-sm tabular-nums placeholder:text-slate-400 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-100" />
                        <span className="text-xs tabular-nums text-slate-500">{pct}%</span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3 border-t border-slate-100 px-5 py-3">
        <SubmitButton size="sm">Save targets</SubmitButton>
        <span className="text-xs text-slate-500">Leave a box empty to use the default.</span>
      </div>
    </ActionForm>
  );
}
