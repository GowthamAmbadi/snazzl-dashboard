"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, str, type ActionState } from "@/lib/actions";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, REACTIONS } from "@/lib/announcements";

type Supa = Awaited<ReturnType<typeof createClient>>;
const refresh = () => revalidatePath("/", "layout");
const uuid = z.uuid();

const postSchema = z.object({
  title: z.string().trim().min(1, "Give the announcement a title").max(150, "Keep the title under 150 characters"),
  body: z.string().max(5000, "Keep the message under 5000 characters"),
  audience_all: z.boolean(),
  departments: z.array(uuid),
  requires_ack: z.boolean(),
  pinned: z.boolean(),
  expires_on: z.iso.date().nullable(),
});

function readPost(form: FormData) {
  return postSchema.safeParse({
    title: str(form, "title"),
    body: (form.get("body") as string | null)?.trim() ?? "",
    audience_all: form.get("audience") === "all",
    departments: form.getAll("department").filter((x): x is string => typeof x === "string" && x !== ""),
    requires_ack: form.get("requires_ack") === "on",
    pinned: form.get("pinned") === "on",
    expires_on: str(form, "expires_on") || null,
  });
}

/** Checks and uploads an attachment through the server (the browser never talks to storage directly). */
async function attach(supabase: Supa, id: string, file: File | null): Promise<string | null> {
  if (!file || file.size === 0) return null;
  if (file.size > ATTACHMENT_MAX_BYTES) return "The attachment is larger than 3 MB.";
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = ATTACHMENT_TYPES[ext];
  if (!type) return "Attach a picture, PDF, Word, Excel or PowerPoint file.";
  const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file";
  const path = `${id}/${Date.now()}-${safe}`;
  const { data: before } = await supabase.from("announcements").select("attachment_path").eq("id", id).maybeSingle();
  const up = await supabase.storage.from("announcements").upload(path, file, { contentType: type, upsert: false });
  if (up.error) return `Attachment upload failed: ${up.error.message}`;
  const { error } = await supabase.rpc("set_announcement_attachment", { p_id: id, p_path: path, p_name: file.name.slice(0, 200), p_type: type });
  if (error) {
    await supabase.storage.from("announcements").remove([path]);
    return friendlyError(error);
  }
  if (before?.attachment_path) await supabase.storage.from("announcements").remove([before.attachment_path]);
  return null;
}

export async function postAnnouncement(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readPost(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const d = p.data;
  if (!d.audience_all && !d.departments.length) return { error: "Choose who it is for." };
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("post_announcement", {
    p_title: d.title, p_body: d.body, p_audience_all: d.audience_all, p_departments: d.audience_all ? [] : d.departments,
    p_requires_ack: d.requires_ack, p_expires_on: d.expires_on, p_pinned: d.pinned,
  });
  if (error) return { error: friendlyError(error) };
  const fileError = await attach(supabase, id as string, form.get("attachment") as File | null);
  refresh();
  if (fileError) return { ok: true, message: `Posted, but: ${fileError}` };
  return { ok: true, message: "Announcement posted. Everyone it's for has been notified." };
}

export async function updateAnnouncement(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  if (!uuid.safeParse(id).success) return { error: "Announcement not found." };
  const p = readPost(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_announcement", {
    p_id: id, p_title: d.title, p_body: d.body, p_requires_ack: d.requires_ack, p_expires_on: d.expires_on, p_pinned: d.pinned,
  });
  if (error) return { error: friendlyError(error) };
  if (form.get("remove_attachment") === "on") {
    const { data: before } = await supabase.from("announcements").select("attachment_path").eq("id", id).maybeSingle();
    const r = await supabase.rpc("set_announcement_attachment", { p_id: id, p_path: null, p_name: "", p_type: "" });
    if (r.error) return { error: friendlyError(r.error) };
    if (before?.attachment_path) await supabase.storage.from("announcements").remove([before.attachment_path]);
  }
  const fileError = await attach(supabase, id, form.get("attachment") as File | null);
  refresh();
  if (fileError) return { ok: true, message: `Saved, but: ${fileError}` };
  return { ok: true, message: "Saved." };
}

export async function deleteAnnouncement(id: string): Promise<{ error?: string }> {
  if (!uuid.safeParse(id).success) return { error: "Announcement not found." };
  const supabase = await createClient();
  const { data: a } = await supabase.from("announcements").select("attachment_path").eq("id", id).maybeSingle();
  // The file first: once the post is gone, storage can no longer tell who may delete it.
  if (a?.attachment_path) await supabase.storage.from("announcements").remove([a.attachment_path]);
  const { data, error } = await supabase.from("announcements").delete().eq("id", id).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: "You can't delete this announcement." };
  refresh();
  return {};
}

export async function pinAnnouncement(id: string, pinned: boolean): Promise<{ error?: string }> {
  if (!uuid.safeParse(id).success) return { error: "Announcement not found." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("pin_announcement", { p_id: id, p_pinned: pinned });
  if (error) return { error: friendlyError(error) };
  refresh();
  return {};
}

export async function remindAnnouncement(id: string): Promise<{ error?: string; count?: number }> {
  if (!uuid.safeParse(id).success) return { error: "Announcement not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remind_announcement", { p_id: id });
  if (error) return { error: friendlyError(error) };
  return { count: Number(data ?? 0) };
}

/** Marks announcements as seen (opening the board, or "Got it" on the banner). */
export async function markSeen(ids: string[]): Promise<void> {
  const valid = ids.filter((id) => uuid.safeParse(id).success).slice(0, 200);
  if (!valid.length) return;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return;
  await supabase.from("announcement_reads")
    .upsert(valid.map((announcement_id) => ({ announcement_id, user_id: uid })), { onConflict: "announcement_id,user_id", ignoreDuplicates: true });
  refresh();
}

/** "I've read this" (the database stamps the time). */
export async function acknowledge(id: string): Promise<{ error?: string }> {
  if (!uuid.safeParse(id).success) return { error: "Announcement not found." };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return { error: "Please sign in again." };
  const now = new Date().toISOString();
  const { error } = await supabase.from("announcement_reads")
    .upsert({ announcement_id: id, user_id: uid, acknowledged_at: now }, { onConflict: "announcement_id,user_id" });
  if (error) return { error: friendlyError(error) };
  refresh();
  return {};
}

export async function toggleReaction(id: string, emoji: string, on: boolean): Promise<{ error?: string }> {
  if (!uuid.safeParse(id).success || !(REACTIONS as readonly string[]).includes(emoji)) return { error: "Not allowed." };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return { error: "Please sign in again." };
  const { error } = on
    ? await supabase.from("announcement_reactions").upsert({ announcement_id: id, user_id: uid, emoji }, { onConflict: "announcement_id,user_id,emoji", ignoreDuplicates: true })
    : await supabase.from("announcement_reactions").delete().eq("announcement_id", id).eq("user_id", uid).eq("emoji", emoji);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/announcements");
  return {};
}
