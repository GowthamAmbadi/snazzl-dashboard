import { redirect } from "next/navigation";
import { FolderKanban } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { TaskList } from "@/components/tasks/task-list";
import { formatDate } from "@/lib/format";
import { loadLookups } from "@/lib/lookups";
import { getProjectProgress, getTasks } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";

export const metadata = { title: "Projects" };

/** Team members: projects they work on, with overall progress and their own tasks in each. */
export default async function MyProjectsPage() {
  const v = await requireViewer();
  if (v.isSuperAdmin) redirect("/departments");
  const supabase = await createClient();
  const [lk, progress, tasks] = await Promise.all([
    loadLookups(supabase, v.departments),
    getProjectProgress(supabase),
    getTasks(supabase, { assigneeId: v.id, includeDone: true }),
  ]);
  const { data: pm } = await supabase.from("project_members").select("project_id").eq("user_id", v.id);
  const mine = new Set((pm ?? []).map((r) => r.project_id));
  const projects = lk.projects.filter((p) => mine.has(p.id) && p.status !== "archived");

  return (
    <>
      <PageHeader title="My work" description="Projects you work on. Progress counts everyone's tasks, weighted by effort." />
      <MyWorkTabs v={v} active="/projects" />
      {!projects.length ? (
        <Card><EmptyState icon={FolderKanban} title="You're not on a project yet" description="When your head assigns you a project task, the project appears here." /></Card>
      ) : (
        <div className="space-y-6">
          {projects.map((p) => {
            const pr = progress.get(p.id);
            const myTasks = tasks.filter((t) => t.project_id === p.id);
            return (
              <Card key={p.id}>
                <CardHeader title={p.name} description={[p.description, p.due_date ? `Due ${formatDate(p.due_date)}` : ""].filter(Boolean).join(" · ") || undefined}
                  action={<span className="text-xs text-slate-500">{pr?.done_count ?? 0}/{pr?.task_count ?? 0} done</span>} />
                <div className="px-5 py-3"><ProgressBar value={pr?.progress ?? 0} showLabel /></div>
                <div className="border-t border-slate-100">
                  <p className="px-5 pt-3 text-xs font-medium text-slate-500">My tasks</p>
                  {myTasks.length ? <TaskList tasks={myTasks} people={lk.peopleName} showAssignee={false} viewerId={v.id} /> : <p className="px-5 py-3 text-sm text-slate-500">None right now.</p>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
