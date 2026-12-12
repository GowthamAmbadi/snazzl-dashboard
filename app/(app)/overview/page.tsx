import Link from "next/link";
import { OutTodayCard } from "@/components/attendance/out-today";
import { AnnouncementBanner } from "@/components/announcements/banner";
import { redirect } from "next/navigation";
import { CalendarDays, CircleCheck, Users, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StatCard } from "@/components/ui/stat-card";
import { MonthlyPlannedSpentChart } from "@/components/money/charts";
import { addDays, dueLabel, formatINR, todayIST, weekStart } from "@/lib/format";
import { loadKpis } from "@/lib/kpi-data";
import { loadLookups } from "@/lib/lookups";
import { addMonths, isSpent, monthEnd, monthStart, type Expense } from "@/lib/money";
import { loadPeopleTasks, statsFor } from "@/lib/people-data";
import { getProjects, getTasks, isOverdue, weightedProgress } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Overview" };

const monthName = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
const timeFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

export default async function OverviewPage() {
  const v = await requireViewer();
  if (!v.isSuperAdmin && !isHead(v)) redirect("/my-day");
  const scope = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const scopeIds = new Set(scope.map((d) => d.id));
  const supabase = await createClient();
  const today = todayIST();
  const thisMonth = monthStart(today);
  const firstMonth = addMonths(thisMonth, -5);
  const monday = weekStart(today);
  const now = new Date();

  const [kpis, tasksAll, lk, { data: meetings }, { data: budgets }, { data: expenses }, people, projects] = await Promise.all([
    loadKpis(supabase),
    getTasks(supabase, { includeDone: true }),
    loadLookups(supabase, v.departments),
    supabase.from("meetings").select("id, title, starts_at, meet_link").eq("status", "scheduled")
      .gte("ends_at", now.toISOString()).lte("starts_at", new Date(now.getTime() + 7 * 86_400_000).toISOString()).order("starts_at").limit(5),
    // Budgets and spend are for Super Admins only; heads get just their team's waiting claims.
    v.isSuperAdmin
      ? supabase.from("budgets").select("department_id, project_id, month, amount").gte("month", firstMonth).lte("month", thisMonth).is("project_id", null)
      : Promise.resolve({ data: [] as { department_id: string | null; project_id: string | null; month: string; amount: number }[] }),
    v.isSuperAdmin
      ? supabase.from("expenses").select("amount, status, expense_date, department_id, submitted_by").gte("expense_date", addMonths(firstMonth, -1)).lte("expense_date", monthEnd(thisMonth))
      : supabase.from("expenses").select("amount, status, expense_date, department_id, submitted_by").eq("status", "submitted").in("department_id", v.headOf).neq("submitted_by", v.id),
    loadPeopleTasks(supabase, thisMonth, addMonths(thisMonth, 1)),
    getProjects(supabase),
  ]);

  const tasks = tasksAll.filter((t) => scopeIds.has(t.department_id));
  const open = tasks.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => isOverdue(t, today)).sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const doneWeek = tasks.filter((t) => t.status === "done" && (t.completed_at ?? "").slice(0, 10) >= monday).length;
  const onTarget = kpis.filter((k) => k.status === "on_track").length;
  const money = ((expenses ?? []) as Pick<Expense, "amount" | "status" | "expense_date" | "department_id">[])
    // Company-wide costs (no department) are returned only to the Super Admin and Finance, so they count here too.
    .filter((e) => e.department_id === null || scopeIds.has(e.department_id)).map((e) => ({ ...e, amount: Number(e.amount) }));
  const bud = (budgets ?? []).filter((b) => b.department_id === null || scopeIds.has(b.department_id));
  const months = Array.from({ length: 6 }, (_, i) => addMonths(firstMonth, i));
  const series = months.map((m) => ({
    month: monthName.format(new Date(m + "T00:00:00Z")),
    planned: bud.filter((b) => b.month === m).reduce((s, b) => s + Number(b.amount), 0),
    spent: money.filter((e) => isSpent(e) && e.expense_date >= m && e.expense_date <= monthEnd(m)).reduce((s, e) => s + e.amount, 0),
  }));
  const cur = series[series.length - 1];
  const activeProjects = projects.filter((p) => p.status === "active" && scopeIds.has(p.department_id));

  // Spending summary: this week, last week, last month (approved + paid), and what's still waiting.
  const sum = (from: string, to: string) => money.filter((e) => isSpent(e) && e.expense_date >= from && e.expense_date <= to).reduce((s, e) => s + e.amount, 0);
  const pendingCount = money.filter((e) => e.status === "submitted" || e.status === "approved").length;
  const lastMonday = addDays(monday, -7);
  const settlementRows = [
    { label: `This week`, detail: `${formatDayShort(monday)} to ${formatDayShort(addDays(monday, 6))}`, amount: sum(monday, addDays(monday, 6)), state: pendingCount ? `${pendingCount} waiting` : "" },
    { label: "Last week", detail: `${formatDayShort(lastMonday)} to ${formatDayShort(addDays(lastMonday, 6))}`, amount: sum(lastMonday, addDays(lastMonday, 6)), state: "" },
    { label: monthName.format(new Date(addMonths(thisMonth, -1) + "T00:00:00Z")) + " (month)", detail: "Last month", amount: sum(addMonths(thisMonth, -1), monthEnd(addMonths(thisMonth, -1))), state: "" },
  ];

  // People performance this month (Super Admin and heads only).
  // One line per person, listing every department of theirs in scope (people can be in several).
  const scopeDepts = new Map<string, string[]>();
  for (const m of lk.members) if (scopeIds.has(m.department_id)) scopeDepts.set(m.user_id, [...(scopeDepts.get(m.user_id) ?? []), lk.deptName[m.department_id]]);
  const scopePeople = [...scopeDepts.entries()].map(([uid, names]) => ({ names, p: lk.people.byId.get(uid) }))
    .filter((x) => x.p?.active).map(({ names, p }) => ({ person: p!, dept: names.join(", "), s: statsFor(p!.id, people.done, people.open) }))
    .filter((x) => x.s.completed > 0).sort((a, b) => b.s.completed - a.s.completed).slice(0, 5);

  const deptStatus = (openN: number, od: number) => (od === 0 ? { tone: "accent" as const, label: "On track" } : od / Math.max(1, openN) > 0.2 ? { tone: "orange" as const, label: "At risk" } : { tone: "slate" as const, label: "Watch" });
  const assignHref = v.isSuperAdmin ? "/departments" : scope[0]?.kind === "business_relations" ? "/departments/business-relations" : `/departments/${scope[0]?.slug ?? ""}`;
  const role = v.isSuperAdmin ? "Super admin · All departments" : `Head · ${scope.map((d) => d.name).join(", ")}`;

  return (
    <>
      <PageHeader title="Overview" description={`${role} · ${new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(now)}`}
        actions={<><LinkButton href={assignHref} variant="secondary" size="lg">Assign task</LinkButton><LinkButton href="/meetings" size="lg">Schedule meet</LinkButton></>} />

      <AnnouncementBanner v={v} />

      <div className="mb-[18px] grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        <StatCard label="KPIs on target" value={`${onTarget} / ${kpis.length}`} hint={kpis.length ? `${kpis.filter((k) => k.status === "off_track").length} off track` : "No KPIs yet"} href="/kpis" />
        <StatCard label="Active projects" value={activeProjects.length} hint={activeProjects.length ? "Across your departments" : "None yet"} />
        <StatCard label="Tasks done this week" value={`${doneWeek} / ${open.length + doneWeek}`} hint={`${overdue.length} overdue`} href="/tasks" />
        {v.isSuperAdmin
          ? <StatCard label="Budget used" value={formatINR(cur.spent)} hint={cur.planned ? `of ${formatINR(cur.planned)} · ${Math.round((cur.spent / cur.planned) * 100)}%` : "No budget set this month"} href="/budget" />
          : <StatCard label="Claims to approve" value={money.length} hint={money.length ? `${formatINR(money.reduce((t, e) => t + e.amount, 0))} waiting` : "Nothing waiting"} href="/approvals" />}
      </div>

      {v.isSuperAdmin && <OutTodayCard />}

      <Card className="mb-[18px]">
        <CardHeader title="Departments" />
        <div className="scroll-thin overflow-x-auto px-5 pb-4">
          <table className="data-table w-full min-w-[640px]">
            <thead><tr><th>Department</th><th className="w-64">Progress</th><th>Tasks done</th><th>Overdue</th><th>Status</th></tr></thead>
            <tbody>
              {scope.map((d) => {
                const dt = tasks.filter((t) => t.department_id === d.id);
                const dOpen = dt.filter((t) => t.status !== "done");
                const recent = dt.filter((t) => t.status !== "done" || (t.completed_at ?? "").slice(0, 10) >= monday);
                const od = dOpen.filter((t) => isOverdue(t, today)).length;
                const st = deptStatus(dOpen.length, od);
                return (
                  <tr key={d.id}>
                    <td className="font-medium"><Link href={d.kind === "business_relations" ? "/br" : `/departments/${d.slug}`} className="hover:text-accent-700">{d.name}</Link></td>
                    <td><ProgressBar value={weightedProgress(recent)} showLabel className="max-w-56" /></td>
                    <td className="tabular-nums">{dt.filter((t) => t.status === "done").length} / {dt.length}</td>
                    <td className={`tabular-nums ${od ? "font-medium text-red-600" : ""}`}>{od}</td>
                    <td>{dt.length ? <Badge tone={st.tone}>{st.label}</Badge> : <span className="text-xs text-slate-400">No tasks</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className={`mb-[18px] grid gap-[18px] ${v.isSuperAdmin ? "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" : ""}`}>
        {v.isSuperAdmin && <Card className="min-w-0">
          <CardHeader title="Budget: planned vs spent (₹ lakh)" action={<Link href="/budget" className="text-[13px] text-accent-700 hover:underline">Budget</Link>} />
          <CardBody>{series.some((r) => r.planned || r.spent) ? <MonthlyPlannedSpentChart rows={series} />
            : <EmptyState icon={Wallet} compact title="No budgets or spend yet" description="Set monthly budgets on the Budget page." />}</CardBody>
        </Card>}
        <Card>
          <CardHeader title="Upcoming meets" action={<Link href="/meetings" className="text-[13px] text-accent-700 hover:underline">Meetings</Link>} />
          {meetings?.length ? (
            <ul className="px-5 pb-3">
              {meetings.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-3 border-t border-slate-100 py-3 first:border-t-0">
                  <span className="min-w-0 truncate text-sm text-slate-900">{m.title}</span>
                  <span className="shrink-0 text-sm text-slate-900">{timeFmt.format(new Date(m.starts_at))}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={CalendarDays} compact title="Nothing scheduled this week" />}
        </Card>
      </div>

      <div className={`mb-[18px] grid gap-[18px] ${v.isSuperAdmin ? "lg:grid-cols-2" : ""}`}>
        <Card>
          <CardHeader title="Overdue tasks" description={overdue.length ? `${overdue.length} past their due date` : undefined} />
          {overdue.length ? (
            <ul className="px-5 pb-3">
              {overdue.slice(0, 5).map((t) => (
                <li key={t.id} className="border-t border-slate-100 first:border-t-0">
                  <Link href={`/tasks/${t.id}`} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0"><span className="block truncate text-sm text-slate-900">{t.title}</span>
                      <span className="block text-xs text-slate-500">{t.assignee_id ? lk.peopleName[t.assignee_id] : "Unassigned"} · {lk.deptName[t.department_id]}</span></span>
                    <span className="shrink-0 text-sm font-medium text-red-600">{dueLabel(t.due_date, today).text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={CircleCheck} compact title="Nothing overdue" />}
        </Card>
        {v.isSuperAdmin && <Card>
          <CardHeader title="Spending" description="Approved + paid" action={<Link href="/budget?view=overall" className="text-[13px] text-accent-700 hover:underline">Budget</Link>} />
          <ul className="px-5 pb-3">
            {settlementRows.map((r) => (
              <li key={r.label} className="flex items-start justify-between gap-3 border-t border-slate-100 py-3 first:border-t-0">
                <span><span className="block text-sm text-slate-900">{r.label}</span><span className="block text-xs text-slate-500">{r.detail}</span></span>
                <span className="text-sm text-slate-900">{formatINR(r.amount)}{r.state && <> · <span className="text-slate-500">{r.state}</span></>}</span>
              </li>
            ))}
          </ul>
        </Card>}
      </div>

      <Card>
        <CardHeader title="People performance" description="Tasks closed this month" action={<Link href="/people" className="text-[13px] text-accent-700 hover:underline">People</Link>} />
        {scopePeople.length ? (
          <ul className="grid px-5 pb-3 md:grid-cols-2 md:gap-x-10">
            {scopePeople.map(({ person, dept, s }) => (
              <li key={person.id} className="flex items-start justify-between gap-3 border-t border-slate-100 py-3">
                <span><span className="block text-sm text-slate-900">{displayName(person)}</span><span className="block text-xs text-slate-500">{dept} · {s.completed} task{s.completed === 1 ? "" : "s"} closed</span></span>
                <span className="text-sm text-slate-900">{s.onTimePct === null ? "–" : `${s.onTimePct}% on time`}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={Users} compact title="No tasks closed this month yet" />}
      </Card>
    </>
  );
}

const dayShort = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
function formatDayShort(d: string) {
  return dayShort.format(new Date(d + "T00:00:00Z"));
}
