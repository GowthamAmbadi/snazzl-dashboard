"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, str, type ActionState } from "@/lib/actions";
import { todayIST } from "@/lib/format";
import { AVATAR_MAX_BYTES, AVATAR_TYPES, dobBounds, profileSchema } from "@/lib/profile";

type Supa = Awaited<ReturnType<typeof createClient>>;

async function uploadPhoto(supabase: Supa, uid: string, file: File): Promise<string | null> {
  if (!AVATAR_TYPES.includes(file.type)) return "The photo must be a JPG, PNG or WebP image.";
  if (file.size > AVATAR_MAX_BYTES) return "The photo must be under 2 MB.";
  const { error } = await supabase.storage.from("avatars")
    .upload(`${uid}/avatar`, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
  if (error) return "The photo couldn't be uploaded. Please try again.";
  // The version number makes every browser fetch the new photo instead of a cached one.
  const { error: e2 } = await supabase.from("profiles").update({ avatar_url: `/api/avatar/${uid}?v=${Date.now()}` }).eq("id", uid);
  return e2 ? friendlyError(e2) : null;
}

/** Saves the signed-in person's own profile. `welcome` = the first-sign-in screen. */
export async function saveProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const p = profileSchema.safeParse({
    full_name: str(form, "full_name"), job_title: str(form, "job_title"), work_phone: str(form, "work_phone"),
    bio: str(form, "bio"), date_of_birth: str(form, "date_of_birth"),
  });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const { min, max } = dobBounds(todayIST());
  if (p.data.date_of_birth < min || p.data.date_of_birth > max) return { error: "Please check your date of birth." };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return { error: "Your session has ended. Please sign in again." };

  const { date_of_birth, ...fields } = p.data;
  const { data: me } = await supabase.from("profiles").select("profile_completed_at").eq("id", uid).single();
  const { error } = await supabase.from("profiles")
    .update({ ...fields, ...(me?.profile_completed_at ? {} : { profile_completed_at: new Date().toISOString() }) }).eq("id", uid);
  if (error) return { error: friendlyError(error) };
  const { error: dobError } = await supabase.from("profile_private")
    .upsert({ user_id: uid, date_of_birth }, { onConflict: "user_id" });
  if (dobError) return { error: friendlyError(dobError) };

  const photo = form.get("photo");
  const photoError = photo instanceof File && photo.size > 0 ? await uploadPhoto(supabase, uid, photo) : null;
  revalidatePath("/", "layout");
  if (form.get("welcome") === "true" && !photoError) redirect("/");
  if (photoError) return { ok: true, message: `Profile saved, but: ${photoError}` };
  return { ok: true, message: "Profile saved." };
}

/** Removes the uploaded photo; initials are shown instead. */
export async function removePhoto(_: ActionState, form: FormData): Promise<ActionState> {
  void form;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return { error: "Your session has ended. Please sign in again." };
  await supabase.storage.from("avatars").remove([`${uid}/avatar`]);
  const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", uid);
  if (error) return { error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Photo removed." };
}

