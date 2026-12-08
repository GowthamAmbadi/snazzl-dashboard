import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ListChecks } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Disclosure } from "@/components/ui/disclosure";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StatCard } from "@/components/ui/stat-card";
import { EditProjectForm } from "@/components/projects/project-forms";
import { BulkTaskForm } from "@/components/tasks/bulk-task-form";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import { formatDate } from "@/lib/format";
import { loadLookups } from "@/lib/lookups";
import { getProjectProgress, getTasks } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { canManageDepartment, displayName, requireViewer } from "@/lib/viewer";
import { MemberControls } from "./member-controls";

export default async function ProjectPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const v = await requireViewer();
  const dept = v.departments.find((d) => d.slug === slug);
  if (!dept) notFound();
  if (!canManageDepartment(v, dept.id)) redirect("/projects");

  const supabase = await createClient();
  const [lk, tasks, progress, { data: pm }] = await Promise.all([
    loadLookups(supabase, v.departments, { projectsFor: dept.id }),
    getTasks(supabase, { projectId: id, includeDone: true }),
    getProjectProgress(supabase, dept.id),
    supabase.from("project_members").select("user_id").eq("project_id", id),
  ]);
  const project = lk.projects.find((p) => p.id === id);
  if (!project) notFound();
  const pr = progress.get(id);
  const memberIds = new Set((pm ?? []).map((m) => m.user_id));
  const members = (lk.membersByDept[dept.id] ?? []).filter((p) => memberIds.has(p.id));
  const others = (lk.peopleByDept[dept.id] ?? []).filter((p) => !memberIds.has(p.id));
  const sorted = [...tasks].sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));

  return (
    <>
      <PageHeader
        breadcrumb={<Link href={`/departments/${dept.slug}`} className="hover:text-slate-800">{dept.name}</Link>}
        title={project.name}
        description={project.description || undefined}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Progress" value={`${Math.round(pr?.progress ?? 0)}%`} hint="Weighted by effort" />
        <StatCard label="Tasks done" value={`${pr?.done_count ?? 0}/${pr?.task_count ?? 0}`} />
        <StatCard label="Overdue" value={pr?.overdue_count ?? 0} tone={pr?.overdue_count ? "danger" : "default"} />
        <StatCard label="Due" value={project.due_date ? formatDate(project.due_date) : "-"} />
      </div>
      <ProgressBar value={pr?.progress ?? 0} className="mb-8" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Tasks" description={`${tasks.length} in this project`} />
            {sorted.length ? <TaskList tasks={sorted} people={lk.peopleName} viewerId={v.id} /> : (
              <EmptyState icon={ListChecks} title="No tasks in this project yet" description="Assign the first one on the right, or quick-add several below." />
            )}
          </Card>
          <Disclosure className="rounded-xl border border-slate-200 bg-white" summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-slate-700" summary="Quick add several tasks">
            <div className="border-t border-slate-100 px-5 py-4">
              <BulkTaskForm departmentId={dept.id} people={lk.peopleByDept[dept.id] ?? []} projects={lk.projectsByDept[dept.id] ?? []} usesProjects defaultProjectId={project.id} />
            </div>
          </Disclosure>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Assign a task" />
            <CardBody>
              <TaskForm departments={[{ id: dept.id, name: dept.name, usesProjects: true }]}
                peopleByDept={lk.peopleByDept} projectsByDept={lk.projectsByDept} defaultProjectId={project.id} submitLabel="Assign task" />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`Team (${members.length})`} />
            <CardBody className="space-y-2">
              {members.map((p) => (
                <div key={p.id} className="flex items-center gap-2 text-sm">
                  <Avatar name={displayName(p)} url={p.avatar_url} size="xs" />
                  <span className="flex-1 truncate">{displayName(p)}</span>
                  <MemberControls projectId={project.id} userId={p.id} mode="remove" />
                </div>
              ))}
              {!members.length && <p className="text-sm text-slate-500">No one yet.</p>}
              {others.length > 0 && <MemberControls projectId={project.id} mode="add" options={others} />}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Project details" />
            <CardBody><EditProjectForm project={project} /></CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
