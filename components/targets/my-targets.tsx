import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { addDays, formatDate, todayIST, weekStart } from "@/lib/format";
import type { createClient } from "@/lib/supabase/server";
import { DeleteActivityButton, LogActivityForm } from "./metric-forms";

type Supa = Awaited<ReturnType<typeof createClient>>;

/**
 * The viewer's own weekly targets as a plain table: target, done, goal. No score, percentage,
 * bar or status colour (team members see no performance data). Manual targets can be logged here.
 */
export async function MyTargets({ supabase, userId }: { supabase: Supa; userId: string }) {
  const week = weekStart(todayIST());
  const [{ data: progress }, { data: metrics }, { data: logs }] = await Promise.all([
    supabase.rpc("weekly_target_progress", { p_week: week }),
    supabase.from("target_metrics").select("id, label, description, source, active"),
    supabase.from("activity_logs").select("id, metric_id, quantity, note, occurred_on")
      .eq("user_id", userId).gte("occurred_on", week).order("created_at", { ascending: false }).limit(10),
  ]);
  const mine = ((progress ?? []) as { user_id: string; metric_id: string; target: number; actual: string }[]).filter((r) => r.user_id === userId);
  if (!mine.length) return null;
  const meta = new Map((metrics ?? []).map((m) => [m.id as string, m as { label: string; description: string; source: string }]));
  const manual = (metrics ?? []).filter((m) => m.source === "manual" && m.active && mine.some((r) => r.metric_id === m.id))
    .map((m) => ({ id: m.id as string, label: m.label as string }));

  return (
    <Card>
      <CardHeader title={`My targets this week (${formatDate(week, { short: true })} to ${formatDate(addDays(week, 6), { short: true })})`} />
      <div className="px-5 pb-4">
        <table className="data-table w-full">
          <thead><tr><th>Target</th><th className="w-20 text-right">Done</th><th className="w-20 text-right">Goal</th></tr></thead>
          <tbody>
            {mine.map((r) => (
              <tr key={r.metric_id}>
                <td>
                  <span className="block text-slate-900">{meta.get(r.metric_id)?.label}</span>
                  {meta.get(r.metric_id)?.description && <span className="block text-xs text-slate-500">{meta.get(r.metric_id)?.description}</span>}
                </td>
                <td className="text-right font-medium tabular-nums">{Number(r.actual)}</td>
                <td className="text-right tabular-nums text-slate-500">{r.target}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {manual.length > 0 && (
        <CardBody className="border-t border-slate-100 pt-4">
          <p className="mb-2 text-[13px] font-medium text-slate-600">Log activity</p>
          <LogActivityForm metrics={manual} />
          {(logs ?? []).length > 0 && (
            <ul className="mt-3 space-y-1">
              {(logs ?? []).map((l) => (
                <li key={l.id} className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="flex-1 truncate">{formatDate(l.occurred_on as string, { short: true })} · {meta.get(l.metric_id as string)?.label} × {l.quantity}{l.note ? ` · ${l.note}` : ""}</span>
                  <DeleteActivityButton id={l.id as string} />
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      )}
    </Card>
  );
}
