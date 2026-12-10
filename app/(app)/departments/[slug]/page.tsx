import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FolderKanban, Gauge, ListChecks, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SlideOver } from "@/components/ui/slide-over";
import { StatCard } from "@/components/ui/stat-card";
import { BrTabs } from "@/components/br/tabs";
import { KpiStatusBadge } from "@/components/kpis/status-badge";
import { BulkProjectForm, NewProjectForm } from "@/components/projects/project-forms";
import { AssignRow, NewProjectRow } from "@/components/tasks/assign-row";
import { StatusBadge } from "@/components/tasks/badges";
import { BulkTaskForm } from "@/components/tasks/bulk-task-form";
import { TaskBoard } from "@/components/tasks/task-board";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import { deptSummary, loadMonth } from "@/lib/budget-data";
import { formatDate, formatINR, todayIST, weekStart } from "@/lib/format";
import { formatKpiValue } from "@/lib/kpi";
import { loadKpis } from "@/lib/kpi-data";
import { loadLookups } from "@/lib/lookups";
import { addMonths, monthStart } from "@/lib/money";
import { loadPeopleTasks, statsFor } from "@/lib/people-data";
import { getProjectProgress, getTasks, isOverdue } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import type { Task } from "@/lib/types";
import { canManageDepartment, displayName, requireViewer } from "@/lib/viewer";

const RATING = ["", "Needs work", "Below", "Good", "Strong", "Outstanding"];

export default async function DepartmentPage({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const dept = v.departments.find((d) => d.slug === slug);
  if (!dept) notFound();
  if (!canManageDepartment(v, dept.id)) redirect("/tasks");

  const supabase = await createClient();
  const today = todayIST();
  const month = monthStart(today);
  const monday = weekStart(today);
  const view = sp.view === "board" ? "board" : "list";
  const [allTasks, lk, progress, kpis, money, peopleTasks, { data: reviews }] = await Promise.all([
    getTasks(supabase, { departmentId: dept.id, includeDone: true }),
    loadLookups(supabase, v.departments, { projectsFor: dept.id }),
    dept.uses_projects ? getProjectProgress(supabase, dept.id) : Promise.resolve(new Map()),
    loadKpis(supabase, { departmentId: dept.id }),
    // Budgets are for Super Admins only.
    v.isSuperAdmin ? loadMonth(supabase, month) : Promise.resolve({ budgets: [], expenses: [] }),
    loadPeopleTasks(supabase, month, addMonths(month, 1)),
    supabase.from("performance_reviews").select("user_id, rating, period_month").order("period_month", { ascending: false }),
  ]);

  const open = allTasks.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => isOverdue(t, today));
  const doneWeek = allTasks.filter((t) => t.status === "done" && (t.completed_at ?? "").slice(0, 10) >= monday).length;
  const team = (lk.membersByDept[dept.id] ?? []).slice().sort((a, b) => displayName(a).localeCompare(displayName(b)));
  // A department can have several heads.
  const headIds = new Set(lk.members.filter((m) => m.department_id === dept.id && m.is_head).map((m) => m.user_id));
  const headNames = [...headIds].map((id) => displayName(lk.people.byId.get(id))).sort();
  const projects = lk.projects.filter((p) => p.department_id === dept.id && p.status !== "archived");
  const projectOptions = lk.projectsByDept[dept.id] ?? [];
  const peopleOptions = lk.peopleByDept[dept.id] ?? [];
  const budget = deptSummary(dept.id, money.budgets, money.expenses);
  const onTarget = kpis.filter((k) => k.status === "on_track").length;
  const latestRating = new Map<string, number>();
  for (const r of reviews ?? []) if (!latestRating.has(r.user_id)) latestRating.set(r.user_id, r.rating);
  const recentOf = (tasks: Task[]) => tasks.filter((t) => t.status !== "done" || (t.completed_at ?? "").slice(0, 10) >= addMonths(month, -1))
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));

  const isBr = dept.kind === "business_relations";
  const deptHref = `/departments/${dept.slug}`;

  return (
    <>
      <PageHeader
        breadcrumb={v.isSuperAdmin ? <Link href="/departments" className="hover:text-slate-900">Departments</Link> : undefined}
        title={dept.name}
        description={<>Department view · {headNames.length ? `${headNames.length > 1 ? "Heads" : "Head"}: ${headNames.join(", ")}` : v.isSuperAdmin ? <Link href="/admin/departments" className="text-accent-700 hover:underline">No head yet: make someone head</Link> : "No head yet"}</>}
        actions={<>
          {/* Technology's dashboard: partner logins live here (Technology heads and Super Admins). */}
          {dept.uses_projects && <LinkButton href="/partners" variant="secondary" size="lg">Partner access</LinkButton>}
          <SlideOver label="Quick add" variant="secondary" size="lg" title="Quick add several tasks" description="Type tasks like a spreadsheet. Enter adds a row.">
            <BulkTaskForm departmentId={dept.id} people={peopleOptions} projects={projectOptions} usesProjects={dept.uses_projects} />
          </SlideOver>
          <SlideOver label="Assign task" size="lg" title="Assign a task" description={`${dept.name}: the assignee list shows this department's people.`}>
            <TaskForm departments={[{ id: dept.id, name: dept.name, usesProjects: dept.uses_projects }]} peopleByDept={lk.peopleByDept} projectsByDept={lk.projectsByDept} submitLabel="Assign task" />
          </SlideOver>
        </>} />
      {isBr && <BrTabs active={deptHref} manager />}

      <div className="mb-[18px] grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        <StatCard label="Tasks done" value={`${allTasks.filter((t) => t.status === "done").length} / ${allTasks.length}`} hint={`${doneWeek} this week`} />
        <StatCard label="Overdue" value={overdue.length} hint="Tasks past due" tone={overdue.length ? "danger" : "default"} />
        <StatCard label="KPIs on target" value={`${onTarget} / ${kpis.length}`} hint={kpis.length ? new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(month + "T00:00:00Z")) : "No KPIs yet"} href={`/kpis?dept=${dept.slug}`} />
        {v.isSuperAdmin
          ? <StatCard label="Budget used" value={formatINR(budget.spent)} hint={budget.planned ? `of ${formatINR(budget.planned)} · ${Math.round((budget.spent / budget.planned) * 100)}%` : "No budget set this month"} href={`/budget?dept=${dept.slug}`} />
          : <StatCard label="Open tasks" value={open.length} hint={`${team.length} ${team.length === 1 ? "person" : "people"} in the team`} />}
      </div>

      <Card className="mb-[18px]">
        <CardHeader title="Assign a task" />
        <CardBody>
          {team.length ? (
            dept.uses_projects && !projectOptions.length
              ? <p className="text-sm text-slate-500">Create a project first: every task in {dept.name} belongs to a project.</p>
              : <AssignRow departmentId={dept.id} people={peopleOptions} projects={projectOptions} usesProjects={dept.uses_projects} />
          ) : (
            <p className="text-sm text-slate-500">Nobody is in this department yet. {v.isSuperAdmin && <Link className="text-accent-700 hover:underline" href="/admin/users">Invite people</Link>}</p>
          )}
        </CardBody>
      </Card>

      {dept.uses_projects ? (
        <Card className="mb-[18px]">
          <CardHeader title="Projects and tasks"
            action={<SlideOver label="More options" variant="ghost" size="sm" title="New project" description="Dates, description and team, or add several at once.">
              <div className="space-y-8"><NewProjectForm departmentId={dept.id} people={peopleOptions} />
                <div className="border-t border-slate-100 pt-6"><p className="mb-3 text-sm font-semibold">Add several projects</p><BulkProjectForm departmentId={dept.id} /></div></div>
            </SlideOver>} />
          <CardBody className="space-y-4">
            <div>
              <p className="mb-1.5 text-[13px] text-slate-500">New project (department head and Super Admin)</p>
              <NewProjectRow departmentId={dept.id} />
            </div>
            {projects.length ? projects.map((p) => {
              const pr = progress.get(p.id);
              const pt = recentOf(allTasks.filter((t) => t.project_id === p.id));
              const late = pr?.overdue_count ?? 0;
              return (
                <div key={p.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link href={`${deptHref}/projects/${p.id}`} className="text-[15px] font-semibold text-slate-900 hover:text-accent-700">{p.name}</Link>
                      <p className="mt-0.5 text-[13px] text-slate-500">{pr?.done_count ?? 0} of {pr?.task_count ?? 0} tasks done{p.due_date ? ` · due ${formatDate(p.due_date)}` : ""} · open and recent shown</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <ProgressBar value={pr?.progress ?? 0} showLabel className="w-36" />
                      <Badge tone={p.status === "on_hold" ? "slate" : late ? "orange" : "accent"}>{p.status === "on_hold" ? "On hold" : late ? `${late} overdue` : "On track"}</Badge>
                    </div>
                  </div>
                  {pt.length ? <TaskTable tasks={pt.slice(0, 8)} people={lk.peopleName} today={today} /> : <p className="mt-3 text-sm text-slate-500">No tasks yet. Assign the first one above.</p>}
                  {pt.length > 8 && <Link href={`${deptHref}/projects/${p.id}`} className="mt-2 inline-block text-[13px] text-accent-700 hover:underline">All {pt.length} tasks</Link>}
                </div>
              );
            }) : <EmptyState icon={FolderKanban} compact title="No projects yet" description="Create the first project above; every task here belongs to a project." />}
          </CardBody>
        </Card>
      ) : (
        <Card className="mb-[18px]">
          <CardHeader title="Tasks" description="Open tasks and those finished in the last month"
            action={<PillTabs size="sm" active={view === "board" ? `${deptHref}?view=board` : deptHref} tabs={[{ href: deptHref, label: "List" }, { href: `${deptHref}?view=board`, label: "Board" }]} className="pb-0" />} />
          <div className={view === "board" ? "px-5 pb-5" : "pb-2"}>
            {recentOf(allTasks).length ? (view === "board"
              ? <TaskBoard tasks={recentOf(allTasks)} people={lk.peopleName} canMove={allTasks.map((t) => t.id)} />
              : <TaskList tasks={recentOf(allTasks)} people={lk.peopleName} viewerId={v.id} />)
              : <EmptyState icon={ListChecks} compact title="No tasks yet" description="Assign one above, or use Quick add to enter several from your notebook." />}
          </div>
        </Card>
      )}

      <div className="grid gap-[18px] lg:grid-cols-2">
        <Card>
          <CardHeader title="KPIs" action={<Link href={`/kpis?dept=${dept.slug}`} className="text-[13px] text-accent-700 hover:underline">All KPIs</Link>} />
          {kpis.length ? (
            <div className="px-5 pb-4">
              <table className="data-table w-full">
                <thead><tr><th>KPI</th><th>Target</th><th>Actual</th><th>Status</th></tr></thead>
                <tbody>
                  {kpis.slice(0, 6).map((k) => (
                    <tr key={k.id}>
                      <td><Link href={`/kpis/${k.id}`} className="hover:text-accent-700">{k.name}</Link></td>
                      <td className="tabular-nums">{formatKpiValue(k.target, k.unit)}</td>
                      <td className="tabular-nums">{formatKpiValue(k.latest?.actual, k.unit)}</td>
                      <td><KpiStatusBadge status={k.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Gauge} compact title="No KPIs yet" action={<LinkButton href={`/kpis?dept=${dept.slug}`} variant="secondary" size="sm">Add a KPI</LinkButton>} />}
        </Card>
        <Card>
          <CardHeader title={`Team (${team.length})`} description="This month" action={v.isSuperAdmin ? <Link href="/admin/users" className="text-[13px] text-accent-700 hover:underline">Manage</Link> : undefined} />
          {team.length ? (
            <div className="px-5 pb-4">
              <table className="data-table w-full">
                <thead><tr><th>Person</th><th>Open</th><th>Closed</th><th>On time</th><th>Review</th></tr></thead>
                <tbody>
                  {team.map((p) => {
                    const s = statsFor(p.id, peopleTasks.done, peopleTasks.open);
                    return (
                      <tr key={p.id}>
                        <td><Link href={p.id === v.id ? "#" : `/people/${p.id}`} className="hover:text-accent-700">{displayName(p)}{headIds.has(p.id) ? " (Head)" : ""}</Link></td>
                        <td className={`tabular-nums ${s.overdue ? "text-red-600" : ""}`}>{s.open}{s.overdue ? ` (${s.overdue} late)` : ""}</td>
                        <td className="tabular-nums">{s.completed}</td>
                        <td className="tabular-nums">{s.onTimePct === null ? "–" : `${s.onTimePct}%`}</td>
                        <td className="text-slate-600">{latestRating.has(p.id) ? RATING[latestRating.get(p.id)!] : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Users} compact title="No team members yet" />}
        </Card>
      </div>
    </>
  );
}

function TaskTable({ tasks, people, today }: { tasks: Task[]; people: Record<string, string>; today: string }) {
  return (
    <table className="data-table mt-3 w-full">
      <thead><tr><th>Task</th><th>Assigned to</th><th>Due</th><th>Status</th></tr></thead>
      <tbody>
        {tasks.map((t) => (
          <tr key={t.id}>
            <td><Link href={`/tasks/${t.id}`} className={`hover:text-accent-700 ${t.status === "done" ? "text-slate-500" : ""}`}>{t.title}</Link>{t.added_by_self && <span className="ml-2 text-xs text-[#8f3d00]">Added by member</span>}</td>
            <td className="text-slate-600">{t.assignee_id ? people[t.assignee_id] ?? "?" : "Unassigned"}</td>
            <td className={isOverdue(t, today) ? "font-medium text-red-600" : "text-slate-600"}>{t.due_date ? formatDate(t.due_date, { short: true }) : "–"}</td>
            <td><StatusBadge status={t.status} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
