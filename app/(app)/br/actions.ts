"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";

const refresh = () => revalidatePath("/", "layout");
const date = z.iso.date().nullable();

const brandSchema = z.object({
  name: z.string().trim().min(1, "Enter the brand name").max(200),
  lead_name: z.string().max(200), lead_role: z.string().max(200), phone: z.string().max(60),
  lead_status: z.string().max(500), last_contacted: date, next_follow_up: date,
  poc: z.string().max(200), location: z.string().max(300), sheet: z.string().max(100),
});

function readBrand(form: FormData) {
  return brandSchema.safeParse({
    name: str(form, "name"), lead_name: str(form, "lead_name"), lead_role: str(form, "lead_role"), phone: str(form, "phone"),
    lead_status: str(form, "lead_status"), last_contacted: optStr(form, "last_contacted"), next_follow_up: optStr(form, "next_follow_up"),
    poc: str(form, "poc"), location: str(form, "location"), sheet: str(form, "sheet"),
  });
}

export async function createBrand(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readBrand(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.from("brands").insert({ ...p.data, list_id: str(form, "list_id") });
  if (error) return { error: error.code === "23505" ? "This brand is already on a list (one record per brand)." : friendlyError(error) };
  refresh();
  return { ok: true, message: "Brand added." };
}

export async function updateBrand(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readBrand(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const listId = optStr(form, "list_id");
  const { error, count } = await supabase.from("brands").update({ ...p.data, ...(listId ? { list_id: listId } : {}) }, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: error.code === "23505" ? "Another record already has that brand name." : friendlyError(error) };
  if (!count) return { error: "You can't edit this brand." };
  refresh();
  return { ok: true, message: "Saved." };
}

export async function changeStage(_: ActionState, form: FormData): Promise<ActionState> {
  const remark = str(form, "remark");
  if (!remark) return { error: "A remark is required to change the stage." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_brand_stage", { p_brand: str(form, "id"), p_stage: str(form, "stage"), p_remark: remark });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Stage changed. The change is recorded in the history." };
}

export async function updateOnboarded(_: ActionState, form: FormData): Promise<ActionState> {
  const pct = str(form, "commission_pct");
  const commission = pct === "" ? null : Number(pct);
  if (commission !== null && !(commission >= 0 && commission <= 100)) return { error: "Commission must be between 0 and 100%." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("onboarded_brands").update({
    category: optStr(form, "category"), contact: str(form, "contact"), area: str(form, "area"), map_link: str(form, "map_link"),
    onboarded_on: str(form, "onboarded_on") || undefined, agreement: str(form, "agreement"), commission_pct: commission,
    catalogue_status: str(form, "catalogue_status") || "pending",
  }, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You can't edit this record." };
  refresh();
  return { ok: true, message: "Saved." };
}

export async function updateCredential(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const status = optStr(form, "status");
  const { error, count } = await supabase.from("partner_credentials").update({
    contact_name: str(form, "contact_name"), email: str(form, "email"), phone: str(form, "phone"), map_link: str(form, "map_link"),
    ...(status ? { status } : {}),
  }, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You can't edit this partner." };
  const password = form.get("password");
  if (typeof password === "string" && password.length > 0) {
    const r = await supabase.rpc("set_partner_password", { p_credential: str(form, "id"), p_password: password });
    if (r.error) return { error: friendlyError(r.error) };
  }
  refresh();
  return { ok: true, message: "Saved." };
}

/** Returns one password to the Super Admin / BR head (the database logs the view). */
export async function revealPassword(credentialId: string): Promise<{ password?: string; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_partner_password", { p_credential: credentialId });
  if (error) return { error: friendlyError(error) };
  return { password: data as string };
}

export async function markCatalogueUpdated(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_catalogue_updated", { p_credential: str(form, "id") });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Marked ready to onboard." };
}

// ---------- Lists ----------
export async function createList(_: ActionState, form: FormData): Promise<ActionState> {
  const name = str(form, "name");
  if (!name) return { error: "Name the list (e.g. \"Ankith, Rohan\")." };
  const supabase = await createClient();
  const { error } = await supabase.from("brand_lists").insert({ name });
  if (error) return { error: error.code === "23505" ? "A list with that name exists." : friendlyError(error) };
  refresh();
  return { ok: true, message: "List created." };
}

export async function addListMember(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("brand_list_members").insert({ list_id: str(form, "list_id"), user_id: str(form, "user_id") });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}

export async function removeListMember(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("brand_list_members").delete().eq("list_id", str(form, "list_id")).eq("user_id", str(form, "user_id"));
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}
