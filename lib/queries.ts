import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { DepartmentMember, Profile, Project, ProjectProgress, Task } from "@/lib/types";
import { EFFORT_WEIGHT } from "@/lib/types";
import { addDays, todayIST, weekStart } from "@/lib/format";

type Supa = Awaited<ReturnType<typeof createClient>>;

export async function getPeople(supabase: Supa) {
  const { data } = await supabase.from("profiles").select("*").order("full_name");
  const list = (data ?? []) as Profile[];
  return { list, byId: new Map(list.map((p) => [p.id, p])) };
}

export async function getMembers(supabase: Supa, departmentId?: string) {
  let q = supabase.from("department_members").select("user_id, department_id, is_head");
  if (departmentId) q = q.eq("department_id", departmentId);
  const { data } = await q;
  return (data ?? []) as DepartmentMember[];
}

export interface TaskFilter {
  departmentId?: string;
  projectId?: string;
  assigneeId?: string;
  status?: string;
  includeDone?: boolean;
}

/** Tasks visible to the caller under RLS, newest-due first. */
export async function getTasks(supabase: Supa, f: TaskFilter = {}) {
  let q = supabase.from("tasks").select("*");
  if (f.departmentId) q = q.eq("department_id", f.departmentId);
  if (f.projectId) q = q.eq("project_id", f.projectId);
  if (f.assigneeId) q = q.eq("assignee_id", f.assigneeId);
  if (f.status) q = q.eq("status", f.status);
  const { data } = await q.order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }).limit(1000);
  let tasks = (data ?? []) as Task[];
  if (!f.includeDone && !f.status) {
    // Keep recently finished work visible for a week so progress is visible.
    const cutoff = addDays(todayIST(), -7);
    tasks = tasks.filter((t) => t.status !== "done" || (t.completed_at ?? "").slice(0, 10) >= cutoff);
  }
  return tasks;
}

export async function getProjects(supabase: Supa, departmentId?: string) {
  let q = supabase.from("projects").select("*");
  if (departmentId) q = q.eq("department_id", departmentId);
  const { data } = await q.order("status").order("name");
  return (data ?? []) as Project[];
}

export async function getProjectProgress(supabase: Supa, departmentId?: string) {
  const { data } = await supabase.rpc("project_progress", departmentId ? { p_department: departmentId } : {});
  const rows = (data ?? []) as ProjectProgress[];
  return new Map(rows.map((r) => [r.project_id, { ...r, progress: Number(r.progress) }]));
}

export function isOverdue(t: Pick<Task, "status" | "due_date">, today = todayIST()) {
  return t.status !== "done" && !!t.due_date && t.due_date < today;
}

/** Effort-weighted progress across tasks (S=1, M=2, L=3). */
export function weightedProgress(tasks: Pick<Task, "effort" | "progress" | "status">[]) {
  const w = tasks.reduce((s, t) => s + EFFORT_WEIGHT[t.effort], 0);
  if (!w) return 0;
  return tasks.reduce((s, t) => s + EFFORT_WEIGHT[t.effort] * (t.status === "done" ? 100 : t.progress), 0) / w;
}

export interface WorkloadRow {
  person: Profile;
  open: number;
  overdue: number;
  blocked: number;
  openEffort: number;
  doneThisWeek: number;
}

/** Workload per person for the given people and tasks. */
export function workload(people: Profile[], tasks: Task[]): WorkloadRow[] {
  const today = todayIST();
  const monday = weekStart(today);
  return people
    .map((person) => {
      const mine = tasks.filter((t) => t.assignee_id === person.id);
      const open = mine.filter((t) => t.status !== "done");
      return {
        person,
        open: open.length,
        overdue: open.filter((t) => isOverdue(t, today)).length,
        blocked: open.filter((t) => t.status === "blocked").length,
        openEffort: open.reduce((s, t) => s + EFFORT_WEIGHT[t.effort], 0),
        doneThisWeek: mine.filter((t) => t.status === "done" && (t.completed_at ?? "").slice(0, 10) >= monday).length,
      };
    })
    .sort((a, b) => b.openEffort - a.openEffort);
}
