import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, CircleCheck, Gauge, IndianRupee, Wallet } from "lucide-react";
import { PlannedSpentChart } from "@/components/money/charts";
import { deptSummary, loadMonth } from "@/lib/budget-data";
import { monthLabel, monthStart } from "@/lib/money";
import { formatINR } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StatCard } from "@/components/ui/stat-card";
import { Sparkline } from "@/components/kpis/sparkline";
import { KpiStatusBadge } from "@/components/kpis/status-badge";
import { dueLabel, todayIST, weekStart } from "@/lib/format";
import { formatKpiValue, periodLabel, type KpiStatus } from "@/lib/kpi";
import { loadKpis } from "@/lib/kpi-data";
import { loadLookups } from "@/lib/lookups";
import { getTasks, isOverdue, weightedProgress } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Overview" };

const SEVERITY: Record<KpiStatus, number> = { off_track: 0, at_risk: 1, no_data: 2, on_track: 3 };
const timeFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function OverviewPage() {
  const v = await requireViewer();
  if (!v.isSuperAdmin && !isHead(v)) redirect("/my-day");
  const scope = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const scopeIds = new Set(scope.map((d) => d.id));
  const supabase = await createClient();
  const now = new Date();
  const month = monthStart(todayIST());
  const [kpis, tasksAll, lk, { data: meetings }, money, { data: waiting }] = await Promise.all([
    loadKpis(supabase),
    getTasks(supabase, { includeDone: true }),
    loadLookups(supabase, v.departments),
    supabase.from("meetings").select("id, title, starts_at, meet_link, status").eq("status", "scheduled")
      .gte("ends_at", now.toISOString()).lte("starts_at", new Date(now.getTime() + 7 * 86_400_000).toISOString()).order("starts_at").limit(6),
    loadMonth(supabase, month),
    supabase.from("expenses").select("status, amount, department_id").in("status", ["submitted", "approved"]),
  ]);
  const moneyRows = scope.map((d) => ({ name: d.name, ...deptSummary(d.id, money.budgets, money.expenses) })).filter((r) => r.planned || r.spent);
  const pend = (waiting ?? []).filter((w) => scopeIds.has(w.department_id));
  const pendSubmitted = pend.filter((w) => w.status === "submitted");
  const pendApproved = pend.filter((w) => w.status === "approved");
  const sumAmt = (xs: { amount: number }[]) => xs.reduce((s, x) => s + Number(x.amount), 0);
  const tasks = tasksAll.filter((t) => scopeIds.has(t.department_id));
  const today = todayIST();
  const monday = weekStart(today);
  const open = tasks.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => isOverdue(t, today)).sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const topKpis = [...kpis].sort((a, b) => SEVERITY[a.status] - SEVERITY[b.status]).slice(0, 8);
  const offTrack = kpis.filter((k) => k.status === "off_track").length;

  return (
    <>
      <PageHeader title="Overview" description={v.isSuperAdmin ? "All departments at a glance." : scope.map((d) => d.name).join(", ")} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Open tasks" value={open.length} href="/tasks" />
        <StatCard label="Overdue tasks" value={overdue.length} tone={overdue.length ? "danger" : "default"} />
        <StatCard label="Done this week" value={tasks.filter((t) => t.status === "done" && (t.completed_at ?? "").slice(0, 10) >= monday).length} tone="success" />
        <StatCard label="KPIs off track" value={`${offTrack} of ${kpis.length}`} tone={offTrack ? "danger" : "default"} href="/kpis" />
      </div>

      <section className="mb-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">KPIs</h2>
          <Link href="/kpis" className="text-xs text-accent-700 hover:underline">All KPIs</Link>
        </div>
        {topKpis.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {topKpis.map((k) => (
              <Link key={k.id} href={`/kpis/${k.id}`} className="rounded-xl border border-slate-200 bg-white p-4 hover:border-accent-200">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">{k.name}</p>
                  <KpiStatusBadge status={k.status} />
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{lk.deptName[k.department_id]}{k.scope === "person" && k.owner_id ? ` · ${lk.peopleName[k.owner_id]}` : ""}</p>
                <p className="mt-3 text-xl font-semibold tabular-nums text-slate-900">{formatKpiValue(k.latest?.actual, k.unit)}
                  <span className="text-sm font-normal text-slate-400"> / {formatKpiValue(k.target, k.unit)}</span></p>
                <div className="mt-1 flex items-end justify-between gap-2">
                  <span className="text-xs text-slate-400">{k.latest ? periodLabel(k.period, k.latest.period_start, true) : "No data yet"}</span>
                  <Sparkline values={k.points.map((p) => p.actual)} width={80} height={24} label={`${k.name} trend`} />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <Card><EmptyState icon={Gauge} compact title="No KPIs yet" action={<Link href="/kpis" className="text-sm text-accent-700 hover:underline">Add the first KPI</Link>} /></Card>
        )}
      </section>

      <div className="mb-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader title="Department progress" description="Effort-weighted progress of open tasks and tasks done this week" />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Department</th><th className="px-3 py-2 text-right font-medium">Open</th>
                <th className="px-3 py-2 text-right font-medium">Overdue</th><th className="px-3 py-2 text-right font-medium">Blocked</th><th className="w-44 px-5 py-2 font-medium">Progress</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {scope.map((d) => {
                  const dt = tasks.filter((t) => t.department_id === d.id);
                  const dOpen = dt.filter((t) => t.status !== "done");
                  const recent = dt.filter((t) => t.status !== "done" || (t.completed_at ?? "").slice(0, 10) >= monday);
                  const od = dOpen.filter((t) => isOverdue(t, today)).length;
                  const bl = dOpen.filter((t) => t.status === "blocked").length;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5"><Link href={`/departments/${d.slug}`} className="font-medium text-slate-900 hover:text-accent-700">{d.name}</Link></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{dOpen.length}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${od ? "font-medium text-red-600" : "text-slate-400"}`}>{od}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${bl ? "font-medium text-red-600" : "text-slate-400"}`}>{bl}</td>
                      <td className="px-5 py-2.5"><ProgressBar value={weightedProgress(recent)} showLabel /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader title="Upcoming meetings" description="Next 7 days" action={<Link href="/meetings" className="text-xs text-accent-700 hover:underline">All</Link>} />
          {meetings?.length ? (
            <ul className="divide-y divide-slate-50">
              {meetings.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-slate-900">{m.title}</p>
                    <p className="text-xs text-slate-500">{timeFmt.format(new Date(m.starts_at))}</p>
                  </div>
                  {m.meet_link && <a href={m.meet_link} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-accent-700 hover:underline">Join</a>}
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={CalendarDays} compact title="Nothing scheduled" />}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0">
          <CardHeader title={`Overdue tasks (${overdue.length})`} />
          {overdue.length ? (
            <ul className="divide-y divide-slate-50">
              {overdue.slice(0, 10).map((t) => {
                const who = t.assignee_id ? lk.peopleName[t.assignee_id] ?? "Unknown" : "Unassigned";
                return (
                  <li key={t.id}>
                    <Link href={`/tasks/${t.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                      <Avatar name={who} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-slate-900">{t.title}</p>
                        <p className="text-xs text-slate-500">{who} · {lk.deptName[t.department_id]}</p>
                      </div>
                      <span className="shrink-0 text-xs font-medium text-red-600">{dueLabel(t.due_date, today).text}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState icon={CircleCheck} compact title="Nothing overdue" />}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Planned vs spent" description={monthLabel(month)} action={<Link href="/budget" className="text-xs text-accent-700 hover:underline">Budget</Link>} />
            {moneyRows.length ? <div className="px-3 pb-3"><PlannedSpentChart rows={moneyRows} /></div>
              : <EmptyState icon={IndianRupee} compact title="No budgets or spend this month" />}
          </Card>
          <Card>
            <CardHeader title="Pending settlements" action={<Link href="/settlements" className="text-xs text-accent-700 hover:underline">Settlements</Link>} />
            {pend.length ? (
              <ul className="divide-y divide-slate-50 text-sm">
                <li><Link href="/settlements?status=submitted" className="flex justify-between px-5 py-2.5 hover:bg-slate-50"><span className="text-slate-700">Waiting for approval ({pendSubmitted.length})</span><span className="font-medium tabular-nums">{formatINR(sumAmt(pendSubmitted))}</span></Link></li>
                <li><Link href="/settlements?status=approved" className="flex justify-between px-5 py-2.5 hover:bg-slate-50"><span className="text-slate-700">Approved, not paid ({pendApproved.length})</span><span className="font-medium tabular-nums">{formatINR(sumAmt(pendApproved))}</span></Link></li>
              </ul>
            ) : <EmptyState icon={Wallet} compact title="Nothing pending" />}
          </Card>
        </div>
      </div>
    </>
  );
}
