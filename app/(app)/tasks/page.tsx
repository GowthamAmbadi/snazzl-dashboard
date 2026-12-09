import Link from "next/link";
import { ListChecks } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { SlideOver } from "@/components/ui/slide-over";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import { TaskBoard } from "@/components/tasks/task-board";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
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
  // Managers see the board first (as in the sample); team members their list first.
  const view = sp.view === "board" || sp.view === "list" ? sp.view : manager ? "board" : "list";
  const scopeDepts = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const deptFilter = manager ? scopeDepts.find((d) => d.slug === sp.dept) : undefined;
  const show = sp.show === "all" ? "all" : "open";

  const [tasks, lk] = await Promise.all([
    getTasks(supabase, { departmentId: deptFilter?.id, assigneeId: manager ? undefined : v.id, includeDone: show === "all" }),
    loadLookups(supabase, v.departments),
  ]);
  const visible = manager ? tasks : tasks.filter((t) => t.assignee_id === v.id);
  const overdue = visible.filter((t) => isOverdue(t)).length;

  const href = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, val] of Object.entries({ dept: deptFilter?.slug, view, show, ...patch })) {
      if (!val || (k === "show" && val === "open") || (k === "view" && val === (manager ? "board" : "list"))) continue;
      q.set(k, val);
    }
    const s = q.toString();
    return `/tasks${s ? `?${s}` : ""}`;
  };

  const myDepts = v.departments.filter((d) => v.memberships.some((m) => m.department_id === d.id))
    .map((d) => ({ id: d.id, name: d.name, usesProjects: d.uses_projects }));
  const myProjects: Record<string, { id: string; name: string }[]> = {};
  for (const [deptId, list] of Object.entries(lk.projectsByDept)) myProjects[deptId] = list;
  const people = deptFilter ? lk.membersByDept[deptFilter.id] ?? []
    : Array.from(new Map(scopeDepts.flatMap((d) => lk.membersByDept[d.id] ?? []).map((p) => [p.id, p])).values());

  return (
    <>
      <PageHeader
        title={manager ? "Tasks" : "My work"}
        description={manager ? "Allocation and tracking. Tasks are assigned inside each department." : "Your tasks: add your own, update progress, or mark something blocked."}
        actions={!manager && myDepts.length ? (
          <SlideOver label="Add my task" size="lg" title="Add my task" description="It counts right away; your head can see it.">
            <TaskForm departments={myDepts} peopleByDept={{}} projectsByDept={myProjects} fixedAssignee={{ id: v.id, name: "Me" }} />
          </SlideOver>
        ) : undefined} />
      <MyWorkTabs v={v} active="/tasks" />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        {manager && scopeDepts.length > 1 && (
          <PillTabs className="min-w-0 flex-1" active={href({})}
            tabs={[{ href: href({ dept: undefined }), label: "All departments" }, ...scopeDepts.map((d) => ({ href: href({ dept: d.slug }), label: d.name }))]} />
        )}
        <div className={manager && scopeDepts.length > 1 ? "" : "flex-1"} />
        <PillTabs size="sm" className="shrink-0" active={href({})}
          tabs={[{ href: href({ view: "board" }), label: "Board" }, { href: href({ view: "list" }), label: "List" }]} />
        <PillTabs size="sm" className="shrink-0" active={href({})}
          tabs={[{ href: href({ show: "open" }), label: "Open" }, { href: href({ show: "all" }), label: "All" }]} />
      </div>

      {view === "board" ? (
        <div className="mb-[18px]">
          <TaskBoard tasks={visible} people={lk.peopleName} projects={lk.projectName}
            canMove={visible.filter((t) => manager || t.assignee_id === v.id).map((t) => t.id)} />
        </div>
      ) : (
        <Card className="mb-[18px]">
          <CardHeader title={`${visible.length} task${visible.length === 1 ? "" : "s"}`} description={overdue ? <span className="text-red-600">{overdue} overdue</span> : undefined} />
          {visible.length ? (
            <TaskList tasks={visible} people={lk.peopleName} projects={lk.projectName} departments={lk.deptName}
              showDepartment={manager && !deptFilter} showAssignee={manager} viewerId={v.id} />
          ) : (
            <EmptyState icon={ListChecks} title={manager ? "No tasks yet" : "Nothing on your plate"}
              description={manager ? "Open a department to assign the first tasks." : "Tasks assigned to you will show up here. You can also add your own."} />
          )}
        </Card>
      )}

      {manager && (
        <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card className="min-w-0">
            <CardHeader title="Workload" description={deptFilter ? deptFilter.name : "All your departments"} />
            {people.length ? <WorkloadTable rows={workload(people, tasks)} /> : <p className="px-5 pb-5 text-sm text-slate-500">No one yet.</p>}
          </Card>
          <Card className="h-fit">
            <CardHeader title="Assign a task" description="Tasks are assigned inside each department. Choose one:" />
            <CardBody className="space-y-2.5">
              {scopeDepts.map((d) => (
                <Link key={d.id} href={d.kind === "business_relations" ? "/departments/business-relations" : `/departments/${d.slug}`}
                  className="flex h-11 items-center justify-center rounded-lg border border-slate-200 text-sm font-medium text-slate-900 hover:border-accent-200 hover:bg-accent-50">
                  {d.name}
                </Link>
              ))}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
