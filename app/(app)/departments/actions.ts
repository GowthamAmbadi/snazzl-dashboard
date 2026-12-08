"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";

const projectSchema = z.object({
  department_id: z.uuid(),
  name: z.string().min(1, "Give the project a name").max(120),
  description: z.string().max(5000).default(""),
  status: z.enum(["active", "on_hold", "completed", "archived"]).default("active"),
  start_date: z.iso.date().nullable(),
  due_date: z.iso.date().nullable(),
});

function readProject(form: FormData) {
  return projectSchema.safeParse({
    department_id: str(form, "department_id"),
    name: str(form, "name"),
    description: str(form, "description"),
    status: optStr(form, "status") ?? "active",
    start_date: optStr(form, "start_date"),
    due_date: optStr(form, "due_date"),
  });
}

export async function createProject(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = readProject(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").insert(parsed.data).select("id").single();
  if (error) return { error: friendlyError(error) };
  const members = form.getAll("member_ids").map(String).filter(Boolean);
  if (members.length) {
    const { error: mErr } = await supabase.from("project_members").insert(members.map((user_id) => ({ project_id: data.id, user_id })));
    if (mErr) return { error: friendlyError(mErr) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Project created." };
}

/** Fast entry: one project per line, "Name | due date (optional)". */
export async function createProjectsBulk(_: ActionState, form: FormData): Promise<ActionState> {
  const department_id = str(form, "department_id");
  const lines = str(form, "lines").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { error: "Type at least one project name." };
  const rows = [];
  for (const [i, line] of lines.entries()) {
    const [name, due] = line.split("|").map((s) => s.trim());
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: `Line ${i + 1}: write the due date as YYYY-MM-DD.` };
    rows.push({ department_id, name, description: "", status: "active" as const, start_date: null, due_date: due || null });
  }
  const parsed = z.array(projectSchema).safeParse(rows);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.from("projects").insert(parsed.data);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: `${rows.length} project${rows.length === 1 ? "" : "s"} created.` };
}

export async function updateProject(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = readProject(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error, count } = await supabase.from("projects").update(parsed.data, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You don't have permission to change this project." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

export async function addProjectMember(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("project_members").insert({ project_id: str(form, "project_id"), user_id: str(form, "user_id") });
  if (error) return { error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeProjectMember(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("project_members").delete().eq("project_id", str(form, "project_id")).eq("user_id", str(form, "user_id"));
  if (error) return { error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true };
}
