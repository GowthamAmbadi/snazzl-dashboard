"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";

const taskSchema = z.object({
  department_id: z.uuid("Choose a department"),
  project_id: z.uuid().nullable(),
  title: z.string().min(1, "Give the task a title").max(200),
  description: z.string().max(5000).default(""),
  assignee_id: z.uuid().nullable(),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  effort: z.enum(["S", "M", "L"]).default("M"),
  due_date: z.iso.date().nullable(),
});

function refresh() {
  revalidatePath("/", "layout");
}

function readTask(form: FormData) {
  return taskSchema.safeParse({
    department_id: str(form, "department_id"),
    project_id: optStr(form, "project_id"),
    title: str(form, "title"),
    description: str(form, "description"),
    assignee_id: optStr(form, "assignee_id"),
    priority: optStr(form, "priority") ?? "medium",
    effort: optStr(form, "effort") ?? "M",
    due_date: optStr(form, "due_date"),
  });
}

export async function createTask(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = readTask(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert(parsed.data);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Task added." };
}

/** Fast entry: several tasks at once. Rows arrive as JSON in the "rows" field. */
export async function createTasksBulk(_: ActionState, form: FormData): Promise<ActionState> {
  let raw: unknown;
  try {
    raw = JSON.parse(str(form, "rows") || "[]");
  } catch {
    return { error: "Could not read the rows." };
  }
  const departmentId = str(form, "department_id");
  const rows = z.array(z.record(z.string(), z.unknown())).parse(raw)
    .filter((r) => String(r.title ?? "").trim() !== "")
    .map((r) => ({
      department_id: departmentId,
      project_id: (r.project_id as string) || null,
      title: String(r.title).trim(),
      description: "",
      assignee_id: (r.assignee_id as string) || null,
      priority: (r.priority as string) || "medium",
      effort: (r.effort as string) || "M",
      due_date: (r.due_date as string) || null,
    }));
  if (!rows.length) return { error: "Add at least one task title." };
  const parsed = z.array(taskSchema).safeParse(rows);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: `Row ${Number(issue?.path[0] ?? 0) + 1}: ${issue?.message}` };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert(parsed.data);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: `${rows.length} task${rows.length === 1 ? "" : "s"} added.` };
}

export async function updateTaskDetails(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  const parsed = readTask(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const supabase = await createClient();
  const { error, count } = await supabase.from("tasks").update(parsed.data, { count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You don't have permission to change this task." };
  refresh();
  return { ok: true, message: "Saved." };
}

export async function updateTaskProgress(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  const progress = Math.max(0, Math.min(100, Math.round(Number(str(form, "progress")) || 0)));
  const status = z.enum(["todo", "in_progress", "in_review", "blocked", "done"]).safeParse(str(form, "status"));
  if (!status.success) return { error: "Choose a status" };
  const supabase = await createClient();
  const { error, count } = await supabase.from("tasks").update({ progress, status: status.data }, { count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You don't have permission to update this task." };
  const note = str(form, "note");
  if (note) {
    const { error: noteErr } = await supabase.from("task_notes").insert({ task_id: id, body: note });
    if (noteErr) return { error: friendlyError(noteErr) };
  }
  refresh();
  return { ok: true, message: status.data === "blocked" ? "Marked blocked. Your head has been notified." : "Progress updated." };
}

/** Used by the board (drag and drop / quick move). */
export async function setTaskStatus(id: string, status: string): Promise<ActionState> {
  const parsed = z.enum(["todo", "in_progress", "in_review", "blocked", "done"]).safeParse(status);
  if (!parsed.success) return { error: "Unknown status" };
  const supabase = await createClient();
  const { error, count } = await supabase.from("tasks").update({ status: parsed.data }, { count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You don't have permission to move this task." };
  refresh();
  return { ok: true };
}

export async function addTaskNote(_: ActionState, form: FormData): Promise<ActionState> {
  const body = str(form, "body");
  if (!body) return { error: "Write a note first." };
  const supabase = await createClient();
  const { error } = await supabase.from("task_notes").insert({ task_id: str(form, "task_id"), body });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}

export async function deleteTask(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error, count } = await supabase.from("tasks").delete({ count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You can't delete this task." };
  refresh();
  return { ok: true, message: "Task deleted." };
}
