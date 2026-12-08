import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { DueText, PriorityBadge, StatusBadge } from "@/components/tasks/badges";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, timeAgo } from "@/lib/format";
import { getPeople, getProjects } from "@/lib/queries";
import type { Task, TaskNote } from "@/lib/types";
import { displayName, requireViewer } from "@/lib/viewer";
import { DeleteTaskButton, EditTaskForm, NoteForm, ProgressForm } from "./task-forms";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await requireViewer();
  const supabase = await createClient();
  const { data: task } = await supabase.from("tasks").select("*").eq("id", id).maybeSingle<Task>();
  if (!task) notFound();

  const [{ data: notes }, people, projects, { data: members }] = await Promise.all([
    supabase.from("task_notes").select("*").eq("task_id", id).order("created_at", { ascending: true }),
    getPeople(supabase),
    getProjects(supabase, task.department_id),
    supabase.from("department_members").select("user_id").eq("department_id", task.department_id),
  ]);
  const dept = v.departments.find((d) => d.id === task.department_id);
  const project = projects.find((p) => p.id === task.project_id);
  const assignee = task.assignee_id ? people.byId.get(task.assignee_id) : null;
  const creator = task.created_by ? people.byId.get(task.created_by) : null;

  const isManager = v.isSuperAdmin || v.headOf.includes(task.department_id);
  const isAssignee = task.assignee_id === v.id;
  const ownAdded = task.added_by_self && task.created_by === v.id;
  const canEditDetails = isManager || ownAdded;
  const canDelete = isManager || ownAdded;

  const deptPeople = (members ?? [])
    .map((m) => people.byId.get(m.user_id))
    .filter((p): p is NonNullable<typeof p> => !!p && p.active)
    .map((p) => ({ id: p.id, name: displayName(p) }));

  return (
    <>
      <PageHeader
        breadcrumb={
          <span className="flex flex-wrap items-center gap-1">
            {isManager && dept ? <Link href={`/departments/${dept.slug}`} className="hover:text-slate-800">{dept.name}</Link> : <Link href="/tasks" className="hover:text-slate-800">Tasks</Link>}
            {project && <> / {isManager && dept ? <Link href={`/departments/${dept.slug}/projects/${project.id}`} className="hover:text-slate-800">{project.name}</Link> : <Link href="/projects" className="hover:text-slate-800">{project.name}</Link>}</>}
          </span>
        }
        title={task.title}
        actions={canDelete ? <DeleteTaskButton id={task.id} redirectTo={isManager && dept ? `/departments/${dept.slug}` : "/tasks"} /> : undefined}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          {(isAssignee || isManager) && (
            <Card>
              <CardHeader title="Progress" description="Mark blocked if you are stuck: your head is notified." />
              <CardBody><ProgressForm id={task.id} progress={task.progress} status={task.status} /></CardBody>
            </Card>
          )}

          {task.description && (
            <Card>
              <CardHeader title="Description" />
              <CardBody><p className="whitespace-pre-wrap text-sm text-slate-700">{task.description}</p></CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title="Notes" description="Updates and context, newest last." />
            <CardBody className="space-y-4">
              {(notes as TaskNote[] | null)?.length ? (
                <ul className="space-y-3">
                  {(notes as TaskNote[]).map((n) => {
                    const author = people.byId.get(n.author_id);
                    return (
                      <li key={n.id} className="flex gap-3">
                        <Avatar name={displayName(author)} url={author?.avatar_url} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs text-slate-500"><span className="font-medium text-slate-700">{displayName(author)}</span> · <span title={formatDateTime(n.created_at)}>{timeAgo(n.created_at)}</span></p>
                          <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-800">{n.body}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No notes yet.</p>
              )}
              <NoteForm taskId={task.id} />
            </CardBody>
          </Card>

          {canEditDetails && (
            <Card>
              <CardHeader title="Edit details" description={isManager ? undefined : "You can edit tasks you added yourself."} />
              <CardBody>
                <EditTaskForm task={task} isManager={isManager} people={deptPeople}
                  projects={projects.map((p) => ({ id: p.id, name: p.name }))} usesProjects={!!dept?.uses_projects} />
              </CardBody>
            </Card>
          )}
        </div>

        <Card className="h-fit">
          <CardBody className="space-y-4 text-sm">
            <Detail label="Status"><StatusBadge status={task.status} /></Detail>
            <Detail label="Progress"><ProgressBar value={task.progress} showLabel /></Detail>
            <Detail label="Assignee">
              <span className="flex items-center gap-2"><Avatar name={displayName(assignee)} url={assignee?.avatar_url} size="xs" />{displayName(assignee)}</span>
            </Detail>
            <Detail label="Due"><span className="flex flex-col">{task.due_date ? formatDate(task.due_date) : "-"}<DueText due={task.due_date} done={task.status === "done"} /></span></Detail>
            <Detail label="Priority"><PriorityBadge priority={task.priority} /></Detail>
            <Detail label="Effort">{task.effort === "S" ? "Small" : task.effort === "M" ? "Medium" : "Large"}</Detail>
            <Detail label="Department">{dept?.name}</Detail>
            {project && <Detail label="Project">{project.name}</Detail>}
            <Detail label="Created">
              <span>{formatDate(task.created_at.slice(0, 10))}{creator ? ` by ${displayName(creator)}` : ""}</span>
              {task.added_by_self && <div className="mt-1"><Badge tone="orange">Added by {task.created_by === v.id ? "me" : "member"}</Badge></div>}
            </Detail>
            {task.completed_at && <Detail label="Completed">{formatDateTime(task.completed_at)}</Detail>}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-slate-500">{label}</p>
      <div className="text-slate-800">{children}</div>
    </div>
  );
}
