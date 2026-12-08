import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FolderKanban, ListChecks, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Disclosure } from "@/components/ui/disclosure";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { BulkProjectForm, NewProjectForm } from "@/components/projects/project-forms";
import { ProjectCard } from "@/components/projects/project-card";
import { BulkTaskForm } from "@/components/tasks/bulk-task-form";
import { TaskBoard } from "@/components/tasks/task-board";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import { ViewToggle } from "@/components/tasks/view-toggle";
import { WorkloadTable } from "@/components/tasks/workload-table";
import { BrTabs } from "@/components/br/tabs";
import { todayIST, weekStart } from "@/lib/format";
import { loadLookups } from "@/lib/lookups";
import { getProjectProgress, getTasks, isOverdue, weightedProgress, workload } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { canManageDepartment, displayName, requireViewer } from "@/lib/viewer";

export default async function DepartmentPage({
  params, searchParams,
}: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const v = await requireViewer();
  const dept = v.departments.find((d) => d.slug === slug);
  if (!dept) notFound();
  if (!canManageDepartment(v, dept.id)) redirect("/tasks");

  const supabase = await createClient();
  const view = sp.view === "board" ? "board" : "list";
  const [allTasks, lk, progress] = await Promise.all([
    getTasks(supabase, { departmentId: dept.id, includeDone: true }),
    loadLookups(supabase, v.departments, { projectsFor: dept.id }),
    dept.uses_projects ? getProjectProgress(supabase, dept.id) : Promise.resolve(new Map()),
  ]);

  const today = todayIST();
  const monday = weekStart(today);
  const open = allTasks.filter((t) => t.status !== "done");
  const recent = allTasks.filter((t) => t.status !== "done" || (t.completed_at ?? "").slice(0, 10) >= monday);
  const team = (lk.membersByDept[dept.id] ?? []).slice().sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const headId = lk.members.find((m) => m.department_id === dept.id && m.is_head)?.user_id;
  const head = headId ? lk.people.byId.get(headId) : undefined;
  const projects = lk.projects.filter((p) => p.department_id === dept.id);
  const activeProjects = projects.filter((p) => p.status !== "archived");
  const projectOptions = lk.projectsByDept[dept.id] ?? [];
  const peopleOptions = lk.peopleByDept[dept.id] ?? [];

  // Task filters
  const filtered = recent.filter((t) =>
    (!sp.person || t.assignee_id === sp.person) && (!sp.project || t.project_id === sp.project));
  const qs = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, val] of Object.entries({ view, person: sp.person, project: sp.project, ...patch })) {
      if (val && !(k === "view" && val === "list")) q.set(k, val);
    }
    const s = q.toString();
    return `/departments/${dept.slug}${s ? `?${s}` : ""}#tasks`;
  };

  return (
    <>
      <PageHeader
        breadcrumb={v.isSuperAdmin ? <Link href="/departments" className="hover:text-slate-800">Departments</Link> : undefined}
        title={dept.name}
        description={head ? <>Head: {displayName(head)}</> : v.isSuperAdmin ? <Link href="/admin/departments" className="text-accent-700 hover:underline">No head yet. Make someone head</Link> : undefined}
      />

      {dept.kind === "business_relations" && <BrTabs active="/departments/business-relations" manager />}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Progress" value={`${Math.round(weightedProgress(recent))}%`} hint="Effort-weighted, open + this week" />
        <StatCard label="Open tasks" value={open.length} />
        <StatCard label="Overdue" value={open.filter((t) => isOverdue(t, today)).length} tone={open.some((t) => isOverdue(t, today)) ? "danger" : "default"} />
        <StatCard label="Blocked" value={open.filter((t) => t.status === "blocked").length} tone={open.some((t) => t.status === "blocked") ? "danger" : "default"} />
        <StatCard label="Done this week" value={allTasks.filter((t) => t.status === "done" && (t.completed_at ?? "").slice(0, 10) >= monday).length} tone="success" />
      </div>

      {dept.uses_projects && (
        <section className="mb-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Projects</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeProjects.map((p) => (
              <ProjectCard key={p.id} project={p} progress={progress.get(p.id)} href={`/departments/${dept.slug}/projects/${p.id}`} />
            ))}
            {!activeProjects.length && (
              <Card className="sm:col-span-2 lg:col-span-3">
                <EmptyState icon={FolderKanban} title="No projects yet" compact
                  description="Every task here belongs to a project. Create the first one to start assigning work." />
              </Card>
            )}
          </div>
          <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
            <Disclosure className="rounded-xl border border-slate-200 bg-white" defaultOpen={!activeProjects.length} summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-accent-700" summary="+ New project">
              <div className="border-t border-slate-100 px-5 py-4"><NewProjectForm departmentId={dept.id} people={peopleOptions} /></div>
            </Disclosure>
            <Disclosure className="rounded-xl border border-slate-200 bg-white" summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-slate-700" summary="Quick add several projects">
              <div className="border-t border-slate-100 px-5 py-4"><BulkProjectForm departmentId={dept.id} /></div>
            </Disclosure>
          </div>
        </section>
      )}

      <section className="mb-8 grid items-start gap-3 lg:grid-cols-2">
        <Disclosure className="rounded-xl border border-slate-200 bg-white" defaultOpen={!allTasks.length} summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-accent-700" summary="+ Assign a task">
          <div className="border-t border-slate-100 px-5 py-4">
            {team.length ? (
              <TaskForm departments={[{ id: dept.id, name: dept.name, usesProjects: dept.uses_projects }]}
                peopleByDept={lk.peopleByDept} projectsByDept={lk.projectsByDept} submitLabel="Assign task" />
            ) : (
              <p className="text-sm text-slate-500">Nobody is in this department yet. {v.isSuperAdmin && <Link className="text-accent-700 hover:underline" href="/admin/users">Invite people</Link>}</p>
            )}
          </div>
        </Disclosure>
        <Disclosure className="rounded-xl border border-slate-200 bg-white lg:col-span-1" summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-slate-700" summary="Quick add several tasks">
          <div className="border-t border-slate-100 px-5 py-4">
            <BulkTaskForm departmentId={dept.id} people={peopleOptions} projects={projectOptions} usesProjects={dept.uses_projects} />
          </div>
        </Disclosure>
      </section>

      <section id="tasks" className="mb-8 scroll-mt-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold text-slate-900">Tasks</h2>
          <form className="flex flex-wrap gap-2" action={`/departments/${dept.slug}#tasks`}>
            {view === "board" && <input type="hidden" name="view" value="board" />}
            <select key={sp.person ?? "all"} name="person" defaultValue={sp.person ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Filter by person">
              <option value="">Everyone</option>
              {peopleOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {dept.uses_projects && (
              <select key={sp.project ?? "all"} name="project" defaultValue={sp.project ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Filter by project">
                <option value="">All projects</option>
                {projectOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Filter</button>
          </form>
          <ViewToggle view={view} hrefFor={(x) => qs({ view: x })} />
        </div>
        {view === "board" ? (
          <TaskBoard tasks={filtered} people={lk.peopleName} projects={lk.projectName} canMove={filtered.map((t) => t.id)} />
        ) : (
          <Card>
            {filtered.length ? (
              <TaskList tasks={filtered} people={lk.peopleName} projects={lk.projectName} viewerId={v.id} />
            ) : (
              <EmptyState icon={ListChecks} title="No open tasks" description="Assign a task above, or use quick add to enter several from your notebook." />
            )}
          </Card>
        )}
      </section>

      <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Card>
          <CardHeader title="Workload per person" />
          {team.length ? <WorkloadTable rows={workload(team, allTasks)} /> : <EmptyState icon={Users} title="No team members yet" compact />}
        </Card>
        <Card className="h-fit">
          <CardHeader title={`Team (${team.length})`} action={v.isSuperAdmin ? <Link href="/admin/users" className="text-xs text-accent-700 hover:underline">Manage</Link> : undefined} />
          <CardBody className="space-y-2.5">
            {team.map((p) => (
              <Link key={p.id} href={qs({ person: p.id })} className={cn("flex items-center gap-2 text-sm", sp.person === p.id ? "font-medium text-accent-700" : "text-slate-700 hover:text-slate-900")}>
                <Avatar name={displayName(p)} url={p.avatar_url} size="xs" />
                <span className="truncate">{displayName(p)}</span>
                {p.id === headId && <Badge tone="accent">Head</Badge>}
              </Link>
            ))}
            {!team.length && <p className="text-sm text-slate-500">No one yet.</p>}
          </CardBody>
        </Card>
      </section>
    </>
  );
}
