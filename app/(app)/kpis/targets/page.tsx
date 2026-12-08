import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Target } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { EditMetricRow, NewMetricForm } from "@/components/targets/metric-forms";
import { TargetsGrid, type GridRow } from "@/components/targets/targets-grid";
import { addDays, formatDate, todayIST, weekStart } from "@/lib/format";
import type { TargetSource } from "@/lib/kpi";
import { loadLookups } from "@/lib/lookups";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";

export const metadata = { title: "Weekly targets" };

interface Metric { id: string; label: string; default_target: number; active: boolean; source: TargetSource }

export default async function TargetsPage({ searchParams }: { searchParams: Promise<{ dept?: string; week?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const scope = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  if (!scope.length) redirect("/my-day");
  const dept = scope.find((d) => d.slug === sp.dept) ?? scope[0];
  const thisWeek = weekStart(todayIST());
  const week = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? weekStart(sp.week) : thisWeek;

  const supabase = await createClient();
  const [{ data: metricRows }, { data: progress }, lk] = await Promise.all([
    supabase.from("target_metrics").select("id, label, default_target, active, source").eq("department_id", dept.id).order("created_at"),
    supabase.rpc("weekly_target_progress", { p_week: week, p_department: dept.id }),
    loadLookups(supabase, v.departments),
  ]);
  const metrics = (metricRows ?? []) as Metric[];
  const active = metrics.filter((m) => m.active);
  const rowsBy = new Map<string, GridRow>();
  for (const r of (progress ?? []) as { user_id: string; metric_id: string; target: number; target_is_default: boolean; actual: string }[]) {
    const row = rowsBy.get(r.user_id) ?? { user_id: r.user_id, name: lk.peopleName[r.user_id] ?? "Unknown", cells: {} };
    row.cells[r.metric_id] = { target: r.target, isDefault: r.target_is_default, actual: Number(r.actual) };
    rowsBy.set(r.user_id, row);
  }
  const rows = [...rowsBy.values()].sort((a, b) => a.name.localeCompare(b.name));
  const href = (patch: Record<string, string>) => `/kpis/targets?${new URLSearchParams({ dept: dept.slug, week, ...patch })}`;

  return (
    <>
      <PageHeader breadcrumb={<Link href="/kpis" className="hover:text-slate-800">KPIs</Link>} title="Weekly targets"
        description="Set each person's weekly targets (Monday to Sunday). Progress counts logged activity and finished tasks." />

      {scope.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-1.5">
          {scope.map((d) => (
            <Link key={d.id} href={`/kpis/targets?dept=${d.slug}&week=${week}`} className={cn("rounded-full border px-3 py-1 text-xs",
              d.id === dept.id ? "border-accent-200 bg-accent-50 font-medium text-accent-700" : "border-slate-200 bg-white text-slate-600")}>{d.name}</Link>
          ))}
        </div>
      )}

      <div className="mb-4 flex items-center gap-2">
        <Link href={href({ week: addDays(week, -7) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></Link>
        <p className="min-w-48 text-center text-sm font-medium text-slate-800">{formatDate(week, { short: true })} – {formatDate(addDays(week, 6))}{week === thisWeek && <span className="ml-1.5 text-xs font-normal text-accent-700">this week</span>}</p>
        <Link href={href({ week: addDays(week, 7) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Next week"><ChevronRight className="h-4 w-4" /></Link>
        {week !== thisWeek && <Link href={href({ week: thisWeek })} className="text-xs text-accent-700 hover:underline">Back to this week</Link>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="min-w-0">
          <CardHeader title={`${dept.name}: actual / target`} />
          {active.length && rows.length ? (
            <TargetsGrid key={`${dept.id}-${week}`} week={week} metrics={active} rows={rows} />
          ) : (
            <EmptyState icon={Target} compact title={active.length ? "No one in this department yet" : "No weekly targets defined"}
              description={active.length ? "Invite people to the department first." : "Add a target on the right, e.g. \"Demos given\", with a default for everyone."} />
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Add a weekly target" />
            <CardBody><NewMetricForm departmentId={dept.id} /></CardBody>
          </Card>
          {metrics.length > 0 && (
            <Card>
              <CardHeader title="Targets in this department" />
              <CardBody className="space-y-4">{metrics.map((m) => <EditMetricRow key={m.id} metric={m} />)}</CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
