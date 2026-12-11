"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";
import { ATTENDANCE_ORDER, type AttendanceStatus } from "@/lib/attendance";
import { todayIST } from "@/lib/format";

const refresh = () => revalidatePath("/", "layout");

const requestSchema = z.object({
  user_id: z.uuid().nullable(),
  kind: z.enum(["leave", "wfh"], { message: "Choose leave or work from home" }),
  leave_type: z.enum(["personal", "health", "bereavement", "other"]).nullable(),
  start_date: z.iso.date("Choose the first day"),
  end_date: z.iso.date("Choose the last day"),
  day_part: z.enum(["full", "first_half", "second_half"]),
  reason: z.string().max(1000, "Keep the note under 1000 characters"),
}).superRefine((r, ctx) => {
  if (r.kind === "leave" && !r.leave_type) ctx.addIssue({ code: "custom", message: "Choose the type of leave" });
  if (r.leave_type === "other" && !r.reason.trim()) ctx.addIssue({ code: "custom", message: "Tell us what the leave is for" });
  if (r.end_date < r.start_date) ctx.addIssue({ code: "custom", message: "The last day can't be before the first day" });
  if (r.day_part !== "full" && r.start_date !== r.end_date) ctx.addIssue({ code: "custom", message: "A half day must be a single day" });
});

/** Apply for leave or WFH (for yourself; a Super Admin may record it for someone, approved at once). */
export async function applyLeave(_: ActionState, form: FormData): Promise<ActionState> {
  const kind = str(form, "kind");
  const start = str(form, "start_date");
  const end = str(form, "end_date") || start;
  const p = requestSchema.safeParse({
    user_id: optStr(form, "user_id"),
    kind,
    leave_type: kind === "leave" ? optStr(form, "leave_type") : null,
    start_date: start,
    end_date: end,
    day_part: start && start === end ? str(form, "day_part") || "full" : "full",
    reason: str(form, "reason"),
  });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { user_id, ...rest } = p.data;
  // Without user_id the database fills in the signed-in person.
  const row: typeof rest & { user_id?: string } = user_id ? { ...rest, user_id } : rest;
  const { error } = await supabase.from("leave_requests").insert(row);
  if (error) return { error: friendlyError(error) };
  refresh();
  if (user_id) return { ok: true, message: "Recorded and approved." };
  return { ok: true, message: p.data.kind === "wfh" ? "WFH request sent to the Super Admin." : "Leave request sent to the Super Admin." };
}

export async function cancelLeave(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  if (!z.uuid().safeParse(id).success) return { error: "Request not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("leave_requests").update({ status: "cancelled" }).eq("id", id).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: "Request not found." };
  refresh();
  return { ok: true, message: "Request cancelled." };
}

/** Super Admin: approve or reject (a reason is needed to reject). */
export async function decideLeave(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  const decision = str(form, "decision");
  const note = str(form, "note").slice(0, 500);
  if (!z.uuid().safeParse(id).success || !["approved", "rejected"].includes(decision)) return { error: "Request not found." };
  if (decision === "rejected" && !note) return { error: "Give a reason for rejecting." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("leave_requests").update({ status: decision, decision_note: note }).eq("id", id).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: "Request not found." };
  refresh();
  return { ok: true, message: decision === "approved" ? "Approved." : "Rejected." };
}

/**
 * Super Admin: save the day's marks. Fields: date, and s_<user id> = a status, "none" to clear
 * a saved mark, or blank to leave the person unmarked.
 */
export async function saveAttendance(_: ActionState, form: FormData): Promise<ActionState> {
  const day = str(form, "date");
  if (!z.iso.date().safeParse(day).success) return { error: "Choose a date." };
  if (day > todayIST()) return { error: "Attendance can't be marked for a future day." };
  const rows: { user_id: string; day: string; status: AttendanceStatus }[] = [];
  const clear: string[] = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("s_") || typeof value !== "string" || !value) continue;
    const user_id = key.slice(2);
    if (!z.uuid().safeParse(user_id).success) continue;
    if (value === "none") clear.push(user_id);
    else if (ATTENDANCE_ORDER.includes(value as AttendanceStatus)) rows.push({ user_id, day, status: value as AttendanceStatus });
  }
  if (!rows.length && !clear.length) return { error: "Mark at least one person." };
  const supabase = await createClient();
  if (rows.length) {
    const { error } = await supabase.from("attendance").upsert(rows, { onConflict: "user_id,day" });
    if (error) return { error: friendlyError(error) };
  }
  if (clear.length) {
    const { error } = await supabase.from("attendance").delete().eq("day", day).in("user_id", clear);
    if (error) return { error: friendlyError(error) };
  }
  refresh();
  return { ok: true, message: `Attendance saved for ${rows.length} ${rows.length === 1 ? "person" : "people"}${clear.length ? `, ${clear.length} cleared` : ""}.` };
}

export async function saveWeekOff(_: ActionState, form: FormData): Promise<ActionState> {
  const days = form.getAll("week_off").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  if (days.length > 3) return { error: "Choose at most three weekly off days." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("app_settings").update({ week_off: [...new Set(days)].sort() }).eq("id", 1).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: "You don't have permission to do that." };
  refresh();
  return { ok: true, message: "Weekly off saved." };
}

export async function addHoliday(_: ActionState, form: FormData): Promise<ActionState> {
  const day = str(form, "day");
  const name = str(form, "name");
  if (!z.iso.date().safeParse(day).success) return { error: "Choose the date." };
  if (!name || name.length > 100) return { error: "Give the holiday a name." };
  const supabase = await createClient();
  const { error } = await supabase.from("holidays").insert({ day, name });
  if (error) return { error: error.code === "23505" ? "There's already a holiday on that day." : friendlyError(error) };
  refresh();
  return { ok: true, message: "Holiday added." };
}

export async function removeHoliday(_: ActionState, form: FormData): Promise<ActionState> {
  const day = str(form, "day");
  if (!z.iso.date().safeParse(day).success) return { error: "Holiday not found." };
  const supabase = await createClient();
  const { error } = await supabase.from("holidays").delete().eq("day", day);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Holiday removed." };
}
