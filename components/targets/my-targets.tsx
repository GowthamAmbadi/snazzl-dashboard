import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { addDays, formatDate, todayIST, weekStart } from "@/lib/format";
import type { createClient } from "@/lib/supabase/server";
import { DeleteActivityButton, LogActivityForm } from "./metric-forms";

type Supa = Awaited<ReturnType<typeof createClient>>;

/**
 * The viewer's own weekly targets: plain counts ("12 of 20"), with no score, percentage
 * or status colour (Team Members see no performance data). Manual targets can be logged here.
 */
export async function MyTargets({ supabase, userId }: { supabase: Supa; userId: string }) {
  const week = weekStart(todayIST());
  const [{ data: progress }, { data: metrics }, { data: logs }] = await Promise.all([
    supabase.rpc("weekly_target_progress", { p_week: week }),
    supabase.from("target_metrics").select("id, label, source, active"),
    supabase.from("activity_logs").select("id, metric_id, quantity, note, occurred_on")
      .eq("user_id", userId).gte("occurred_on", week).order("created_at", { ascending: false }).limit(10),
  ]);
  const mine = ((progress ?? []) as { user_id: string; metric_id: string; target: number; actual: string }[]).filter((r) => r.user_id === userId);
  if (!mine.length) return null;
  const label = new Map((metrics ?? []).map((m) => [m.id as string, m.label as string]));
  const manual = (metrics ?? []).filter((m) => m.source === "manual" && m.active && mine.some((r) => r.metric_id === m.id))
    .map((m) => ({ id: m.id as string, label: m.label as string }));

  return (
    <Card>
      <CardHeader title="This week's targets" description={`${formatDate(week, { short: true })} – ${formatDate(addDays(week, 6), { short: true })}`} />
      <CardBody className="space-y-4">
        <ul className="space-y-2">
          {mine.map((r) => (
            <li key={r.metric_id} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-slate-700">{label.get(r.metric_id)}</span>
              <span className="tabular-nums text-slate-900"><span className="font-semibold">{Number(r.actual)}</span> <span className="text-slate-500">of {r.target}</span></span>
            </li>
          ))}
        </ul>
        {manual.length > 0 && (
          <div className="border-t border-slate-100 pt-4">
            <p className="mb-2 text-xs font-medium text-slate-600">Log activity</p>
            <LogActivityForm metrics={manual} />
            {(logs ?? []).length > 0 && (
              <ul className="mt-3 space-y-1">
                {(logs ?? []).map((l) => (
                  <li key={l.id} className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="flex-1 truncate">{formatDate(l.occurred_on as string, { short: true })} · {label.get(l.metric_id as string)} × {l.quantity}{l.note ? ` · ${l.note}` : ""}</span>
                    <DeleteActivityButton id={l.id as string} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
