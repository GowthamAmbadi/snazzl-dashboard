import Link from "next/link";
import { ArrowRight, ListChecks } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/components/ui/cn";
import { TaskBoard } from "@/components/tasks/task-board";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import { ViewToggle } from "@/components/tasks/view-toggle";
import { WorkloadTable } from "@/components/tasks/workload-table";
import { loadLookups } from "@/lib/lookups";
import { getTasks, isOverdue, workload } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Tasks" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const supabase = await createClient();
  const manager = v.isSuperAdmin || isHead(v);
  const view = sp.view === "board" ? "board" : "list";

  // Departments the viewer can filter by.
  const scopeDepts = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const deptFilter = manager ? scopeDepts.find((d) => d.slug === sp.dept) : undefined;
  const show = sp.show === "all" ? "all" : "open";

  const [tasks, lk] = await Promise.all([
    getTasks(supabase, {
      departmentId: deptFilter?.id,
      assigneeId: manager ? undefined : v.id,
      includeDone: show === "all",
    }),
    loadLookups(supabase, v.departments),
  ]);
  const visible = manager ? tasks : tasks.filter((t) => t.assignee_id === v.id);

  const href = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = { view, dept: deptFilter?.slug, show, ...patch };
    for (const [k, val] of Object.entries(merged)) if (val && !(k === "view" && val === "list") && !(k === "show" && val === "open")) q.set(k, val);
    const s = q.toString();
    return `/tasks${s ? `?${s}` : ""}`;
  };

  // Team members: add own tasks in their departments.
  const myDepts = v.departments
    .filter((d) => v.memberships.some((m) => m.department_id === d.id))
    .map((d) => ({ id: d.id, name: d.name, usesProjects: d.uses_projects }));
  const myProjectsByDept: Record<string, { id: string; name: string }[]> = {};
  for (const [deptId, list] of Object.entries(lk.projectsByDept)) {
    myProjectsByDept[deptId] = v.isSuperAdmin || v.headOf.includes(deptId)
      ? list
      : list.filter((p) => lk.projects.some((x) => x.id === p.id));
  }

  const overdue = visible.filter((t) => isOverdue(t)).length;
  const people = deptFilter ? lk.membersByDept[deptFilter.id] ?? [] : Array.from(new Map(scopeDepts.flatMap((d) => lk.membersByDept[d.id] ?? []).map((p) => [p.id, p])).values());

  return (
    <>
      <PageHeader
        title={manager ? "Tasks" : "My tasks"}
        description={manager
          ? "Workload and every task across your departments. To assign work, open a department."
          : "Your tasks. Add your own, update progress, or mark something blocked."}
        actions={<ViewToggle view={view} hrefFor={(x) => href({ view: x })} />}
      />

      {manager && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {scopeDepts.map((d) => (
            <Link key={d.id} href={`/departments/${d.slug}`} className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-accent-200">
              <div>
                <p className="text-sm font-medium text-slate-900">{d.name}</p>
                <p className="text-xs text-slate-500">Open dashboard to assign tasks</p>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-accent-600" />
            </Link>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {manager && scopeDepts.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            <FilterChip href={href({ dept: undefined })} active={!deptFilter}>All departments</FilterChip>
            {scopeDepts.map((d) => <FilterChip key={d.id} href={href({ dept: d.slug })} active={deptFilter?.id === d.id}>{d.name}</FilterChip>)}
          </div>
        )}
        <div className="ml-auto flex gap-1.5">
          <FilterChip href={href({ show: "open" })} active={show === "open"}>Open + done this week</FilterChip>
          <FilterChip href={href({ show: "all" })} active={show === "all"}>All</FilterChip>
        </div>
      </div>

      <div className={cn("grid gap-6", !manager && myDepts.length > 0 && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
        <div className="min-w-0 space-y-6">
          {view === "board" ? (
            <TaskBoard tasks={visible} people={lk.peopleName} projects={lk.projectName}
              canMove={visible.filter((t) => manager || t.assignee_id === v.id).map((t) => t.id)} />
          ) : (
            <Card>
              <CardHeader title={`${visible.length} task${visible.length === 1 ? "" : "s"}`}
                description={overdue ? <span className="text-red-600">{overdue} overdue</span> : undefined} />
              {visible.length ? (
                <TaskList tasks={visible} people={lk.peopleName} projects={lk.projectName} departments={lk.deptName}
                  showDepartment={manager && !deptFilter} showAssignee={manager} viewerId={v.id} />
              ) : (
                <EmptyState icon={ListChecks} title={manager ? "No tasks yet" : "Nothing on your plate"}
                  description={manager ? "Open a department to assign the first tasks." : "Tasks assigned to you will show up here. You can also add your own."} />
              )}
            </Card>
          )}

          {manager && people.length > 0 && (
            <Card>
              <CardHeader title="Workload per person" description={deptFilter ? deptFilter.name : "All your departments"} />
              <WorkloadTable rows={workload(people, tasks)} />
            </Card>
          )}
        </div>

        {!manager && myDepts.length > 0 && (
          <Card className="h-fit">
            <CardHeader title="Add my task" description="Counts right away; your head can see it." />
            <CardBody>
              <TaskForm departments={myDepts} peopleByDept={{}} projectsByDept={myProjectsByDept}
                fixedAssignee={{ id: v.id, name: "Me" }} />
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn("rounded-full border px-3 py-1 text-xs",
      active ? "border-accent-200 bg-accent-50 font-medium text-accent-700" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}>
      {children}
    </Link>
  );
}
