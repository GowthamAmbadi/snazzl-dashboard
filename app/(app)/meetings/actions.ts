"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, str, type ActionState } from "@/lib/actions";
import { GoogleError, createEvent, deleteEvent } from "@/lib/google/calendar";
import { getViewer } from "@/lib/viewer";

export interface Invitee { user_id: string; email: string; full_name: string; via_department_id: string | null }

/** Who would be invited. The database enforces the invite rules and raises if not allowed. */
export async function previewInvitees(departments: string[], users: string[]): Promise<{ invitees?: Invitee[]; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resolve_invitees", { p_departments: departments, p_users: users });
  if (error) return { error: friendlyError(error) };
  return { invitees: (data ?? []) as Invitee[] };
}

const schema = z.object({
  title: z.string().trim().min(1, "Give the meeting a title").max(200),
  description: z.string().max(5000),
  date: z.iso.date("Choose a date"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a start time"),
  duration: z.coerce.number().int().min(5).max(600),
  departments: z.array(z.uuid()),
  users: z.array(z.uuid()),
});

export async function scheduleMeeting(_: ActionState, form: FormData): Promise<ActionState> {
  const v = await getViewer();
  if (!v) return { error: "Please sign in again." };
  const p = schema.safeParse({
    title: str(form, "title"), description: str(form, "description"), date: str(form, "date"), time: str(form, "time"),
    duration: str(form, "duration") || "30",
    departments: form.getAll("department_ids").map(String), users: form.getAll("user_ids").map(String),
  });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const { title, description, date, time, duration, departments, users } = p.data;
  const start = new Date(`${date}T${time}:00+05:30`);
  if (start.getTime() < Date.now() - 5 * 60_000) return { error: "That time has already passed." };
  const end = new Date(start.getTime() + duration * 60_000);

  // 1. Check the invite rules (as the signed-in user) and get the list.
  const preview = await previewInvitees(departments, users);
  if (preview.error) return { error: preview.error };
  if (!preview.invitees?.length) return { error: "Choose at least one person to invite." };

  // 2. Create the Google Calendar event with a Meet link; Google sends the invitations.
  let event: Awaited<ReturnType<typeof createEvent>>;
  try {
    event = await createEvent(v.id, { title, description, startIso: start.toISOString(), endIso: end.toISOString(), attendees: preview.invitees.map((i) => i.email) });
  } catch (e) {
    return { error: e instanceof GoogleError ? e.message : "Google Calendar could not create the meeting. Please try again." };
  }

  // 3. Record it in Snazzl (rules checked again in the database) and notify invitees in the app.
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_meeting", {
    p_title: title, p_description: description, p_starts: start.toISOString(), p_ends: end.toISOString(),
    p_departments: departments, p_users: users,
    p_google_event_id: event.id, p_meet_link: event.meetLink, p_calendar_link: event.calendarLink,
  });
  if (error) {
    await deleteEvent(v.id, event.id).catch(() => {});
    return { error: friendlyError(error) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: `Invites sent to ${preview.invitees.length} ${preview.invitees.length === 1 ? "person" : "people"}.` };
}

export async function cancelMeeting(_: ActionState, form: FormData): Promise<ActionState> {
  const v = await getViewer();
  if (!v) return { error: "Please sign in again." };
  const supabase = await createClient();
  const { data: m } = await supabase.from("meetings").select("id, organizer_id, google_event_id, status").eq("id", str(form, "id")).maybeSingle();
  if (!m || m.status === "cancelled") return { error: "Meeting not found." };
  if (m.organizer_id !== v.id && !v.isSuperAdmin) return { error: "Only the organiser can cancel this meeting." };
  if (m.google_event_id && m.organizer_id === v.id) {
    try { await deleteEvent(v.id, m.google_event_id); } catch (e) {
      return { error: e instanceof GoogleError ? e.message : "Google Calendar could not cancel the event." };
    }
  }
  const { error } = await supabase.rpc("cancel_meeting", { p_meeting: m.id });
  if (error) return { error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Meeting cancelled." };
}

export async function disconnectGoogle(): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("disconnect_google");
  if (error) return { error: friendlyError(error) };
  revalidatePath("/meetings");
  return { ok: true };
}
