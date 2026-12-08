import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { EFFORT_WEIGHT, type Task } from "@/lib/types";
import { todayIST } from "@/lib/format";

type Supa = Awaited<ReturnType<typeof createClient>>;

export interface PersonStats { completed: number; onTimePct: number | null; withDue: number; effort: number; open: number; overdue: number }

/** IST month [start, next) as UTC ISO bounds for completed_at. */
function istBounds(fromDate: string, toDateExclusive: string) {
  return { from: new Date(`${fromDate}T00:00:00+05:30`).toISOString(), to: new Date(`${toDateExclusive}T00:00:00+05:30`).toISOString() };
}

/** Tasks finished in the range plus currently open tasks, as visible to the viewer (RLS). */
export async function loadPeopleTasks(supabase: Supa, fromDate: string, toDateExclusive: string) {
  const b = istBounds(fromDate, toDateExclusive);
  const [{ data: done }, { data: open }] = await Promise.all([
    supabase.from("tasks").select("id, assignee_id, effort, due_date, completed_at, status, department_id").eq("status", "done").gte("completed_at", b.from).lt("completed_at", b.to).limit(5000),
    supabase.from("tasks").select("id, assignee_id, effort, due_date, status, department_id").neq("status", "done").limit(5000),
  ]);
  return { done: (done ?? []) as Task[], open: (open ?? []) as Task[] };
}

export function statsFor(userId: string, done: Task[], open: Task[]): PersonStats {
  const today = todayIST();
  const mine = done.filter((t) => t.assignee_id === userId);
  const withDue = mine.filter((t) => t.due_date);
  const onTime = withDue.filter((t) => new Date(t.completed_at!).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) <= t.due_date!);
  const myOpen = open.filter((t) => t.assignee_id === userId);
  return {
    completed: mine.length,
    withDue: withDue.length,
    onTimePct: withDue.length ? Math.round((onTime.length / withDue.length) * 100) : null,
    effort: mine.reduce((s, t) => s + EFFORT_WEIGHT[t.effort], 0),
    open: myOpen.length,
    overdue: myOpen.filter((t) => t.due_date && t.due_date < today).length,
  };
}
