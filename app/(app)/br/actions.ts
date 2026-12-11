"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";

type Supa = Awaited<ReturnType<typeof createClient>>;
const refresh = () => revalidatePath("/", "layout");
const req = (label: string, max = 300) => z.string().trim().min(1, `Fill in ${label}`).max(max);

// Every field is required when adding or editing a lead.
const brandSchema = z.object({
  name: req("the brand name", 200),
  lead_name: req("the lead name", 200), lead_role: req("the role", 200), phone: req("the phone number", 60),
  lead_status: req("the lead status", 500),
  last_contacted: z.iso.date("Fill in Last contacted (DD/MM/YYYY)"),
  next_follow_up: z.iso.date("Fill in Next follow-up (DD/MM/YYYY)"),
  poc: req("the Snazzl. POC", 200), location: req("the location"),
});

function readBrand(form: FormData) {
  return brandSchema.safeParse({
    name: str(form, "name"), lead_name: str(form, "lead_name"), lead_role: str(form, "lead_role"), phone: str(form, "phone"),
    lead_status: str(form, "lead_status"), last_contacted: str(form, "last_contacted"), next_follow_up: str(form, "next_follow_up"),
    poc: str(form, "poc"), location: str(form, "location"),
  });
}

/** The owner's personal brand list (the database checks who may add for whom). */
async function listForOwner(supabase: Supa, ownerId: string): Promise<{ id?: string; error?: string }> {
  if (!ownerId) return { error: "Choose the owner." };
  const { data, error } = await supabase.rpc("brand_list_for_owner", { p_user: ownerId });
  if (error) return { error: friendlyError(error) };
  return { id: data as string };
}

export async function createBrand(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readBrand(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const list = await listForOwner(supabase, str(form, "owner_id"));
  if (list.error) return { error: list.error };
  const { error } = await supabase.from("brands").insert({ ...p.data, list_id: list.id });
  if (error) return { error: error.code === "23505" ? "This brand already exists (one record per brand)." : friendlyError(error) };
  refresh();
  return { ok: true, message: "Brand added." };
}

export async function updateBrand(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readBrand(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  // Only the head changes the owner (the field is shown only to them).
  const ownerId = optStr(form, "owner_id");
  let listId: string | undefined;
  if (ownerId) {
    const list = await listForOwner(supabase, ownerId);
    if (list.error) return { error: list.error };
    listId = list.id;
  }
  const { error, count } = await supabase.from("brands").update({ ...p.data, ...(listId ? { list_id: listId } : {}) }, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: error.code === "23505" ? "Another brand already has that name." : friendlyError(error) };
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

// Onboarded brands: every field is required.
const onboardedSchema = z.object({
  category: z.enum(["men", "women", "kids", "mixed", "other"], { message: "Choose the category" }),
  contact: req("the contact"), area: req("the area"),
  map_link: z.url({ message: "Enter the map link (https://…)", protocol: /^https?$/ }),
  onboarded_on: z.iso.date("Fill in Onboarded on (DD/MM/YYYY)"),
  agreement: req("the agreement"),
  commission_pct: z.coerce.number({ message: "Enter the commission %" }).min(0, "Commission must be 0–100%").max(100, "Commission must be 0–100%"),
  catalogue_done: z.enum(["yes", "no"], { message: "Choose Catalogue: Done or Not done" }),
  app_integration: z.enum(["yes", "no"], { message: "Choose App integration: Yes or No" }),
  owner_name: req("the brand owner's name", 200),
  owner_phone: req("the owner's phone number", 60),
  owner_email: z.email({ message: "Enter the owner's personal email" }).max(254).transform((e) => e.toLowerCase()),
});

function readOnboarded(form: FormData) {
  return onboardedSchema.safeParse({
    category: str(form, "category") || undefined, contact: str(form, "contact"), area: str(form, "area"), map_link: str(form, "map_link"),
    onboarded_on: str(form, "onboarded_on"), agreement: str(form, "agreement"),
    commission_pct: str(form, "commission_pct") === "" ? undefined : str(form, "commission_pct"),
    catalogue_done: str(form, "catalogue_done") || undefined, app_integration: str(form, "app_integration") || undefined,
    owner_name: str(form, "owner_name"), owner_phone: str(form, "owner_phone"), owner_email: str(form, "owner_email"),
  });
}

export async function updateOnboarded(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readOnboarded(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const { catalogue_done, app_integration, ...rest } = p.data;
  const supabase = await createClient();
  const { data: row, error, count } = await supabase.from("onboarded_brands")
    .update({ ...rest, app_integration: app_integration === "yes" }, { count: "exact" }).eq("id", str(form, "id")).select("brand_id").maybeSingle();
  if (error) return { error: friendlyError(error) };
  if (!count || !row) return { error: "You can't edit this record." };
  // Catalogue status goes through set_catalogue, which also moves a waiting partner on.
  const c = await supabase.rpc("set_catalogue", { p_brand: row.brand_id, p_done: catalogue_done === "yes", p_app: app_integration === "yes" });
  if (c.error) return { error: friendlyError(c.error) };
  refresh();
  return { ok: true, message: "Saved." };
}

export async function addOnboardedBrand(_: ActionState, form: FormData): Promise<ActionState> {
  const name = str(form, "name");
  if (!name) return { error: "Fill in the brand name" };
  const ownerId = str(form, "owner_id");
  if (!ownerId) return { error: "Choose the owner." };
  const p = readOnboarded(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_onboarded_brand", {
    p_name: name, p_owner: ownerId, p_category: d.category, p_contact: d.contact, p_area: d.area, p_map_link: d.map_link,
    p_onboarded_on: d.onboarded_on, p_agreement: d.agreement, p_commission: d.commission_pct,
    p_catalogue_done: d.catalogue_done === "yes", p_app_integration: d.app_integration === "yes",
    p_owner_name: d.owner_name, p_owner_phone: d.owner_phone, p_owner_email: d.owner_email,
  });
  if (error) return { error: error.code === "23505" ? "This brand already exists (one record per brand)." : friendlyError(error) };
  refresh();
  return { ok: true, message: `${name} added as onboarded.` };
}

/** Move a lead to Onboarded in one step, with every onboarding detail (the database checks who may). */
export async function moveToOnboarded(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "brand_id");
  if (!z.uuid().safeParse(id).success) return { error: "Brand not found." };
  const p = readOnboarded(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("onboard_brand", {
    p_brand: id, p_category: d.category, p_contact: d.contact, p_area: d.area, p_map_link: d.map_link,
    p_onboarded_on: d.onboarded_on, p_agreement: d.agreement, p_commission: d.commission_pct,
    p_catalogue_done: d.catalogue_done === "yes", p_app_integration: d.app_integration === "yes",
    p_owner_name: d.owner_name, p_owner_phone: d.owner_phone, p_owner_email: d.owner_email,
    p_remark: str(form, "remark").slice(0, 500),
  });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: `${str(form, "brand_name") || "Brand"} moved to Onboarded brands.` };
}

/** BR head / Super Admin: undo a move to Onboarded (restores the earlier stage). */
export async function moveBackToLeads(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "brand_id");
  const remark = str(form, "remark");
  if (!z.uuid().safeParse(id).success) return { error: "Brand not found." };
  if (!remark) return { error: "Write why it is moving back." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_brand_back_to_leads", { p_brand: id, p_remark: remark.slice(0, 500) });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Moved back to Brand acquisition." };
}

/**
 * Records an MOU the browser has just uploaded to storage (mou/<brand id>/...) and removes the
 * one it replaces. Runs as the signed-in user, so only people who see the brand can do it.
 */
export async function saveMou(brandId: string, path: string, name: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(brandId).success || !path.startsWith(`${brandId}/`) || path.includes("..")) return { error: "Upload failed." };
  const supabase = await createClient();
  const { data: before } = await supabase.from("onboarded_brands").select("mou_path").eq("brand_id", brandId).maybeSingle();
  const { data, error } = await supabase.from("onboarded_brands")
    .update({ mou_path: path, mou_name: name.slice(0, 200) }).eq("brand_id", brandId).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: "You can't change this brand." };
  if (before?.mou_path && before.mou_path !== path) await supabase.storage.from("mou").remove([before.mou_path]);
  refresh();
  return {};
}

export async function removeMou(brandId: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(brandId).success) return { error: "Brand not found." };
  const supabase = await createClient();
  const { data: before } = await supabase.from("onboarded_brands").select("mou_path").eq("brand_id", brandId).maybeSingle();
  const { data, error } = await supabase.from("onboarded_brands").update({ mou_path: null }).eq("brand_id", brandId).select("id");
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: "You can't change this brand." };
  if (before?.mou_path) await supabase.storage.from("mou").remove([before.mou_path]);
  refresh();
  return {};
}

/** BR head / Super Admin: delete a brand completely (with a reason; a copy goes to the audit log). */
export async function deleteBrand(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "brand_id");
  const reason = str(form, "reason");
  if (!z.uuid().safeParse(id).success) return { error: "Brand not found." };
  if (!reason) return { error: "Write why it is being deleted." };
  const supabase = await createClient();
  const { data: o } = await supabase.from("onboarded_brands").select("mou_path").eq("brand_id", id).maybeSingle();
  const { error } = await supabase.rpc("delete_brand", { p_brand: id, p_reason: reason.slice(0, 500) });
  if (error) return { error: friendlyError(error) };
  if (o?.mou_path) await supabase.storage.from("mou").remove([o.mou_path]);
  refresh();
  return { ok: true, message: `${str(form, "brand_name") || "Brand"} deleted.` };
}

export async function saveCatalogue(_: ActionState, form: FormData): Promise<ActionState> {
  const done = str(form, "catalogue_done"), app = str(form, "app_integration");
  if (!["yes", "no"].includes(done) || !["yes", "no"].includes(app)) return { error: "Choose Catalogue and App integration." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_catalogue", { p_brand: str(form, "brand_id"), p_done: done === "yes", p_app: app === "yes" });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Catalogue saved." };
}

// ---------- Partner access (Technology head and Super Admins) ----------
const credentialSchema = z.object({
  contact_name: req("the contact"), email: z.email("Enter a valid email"), phone: req("the phone", 60),
  map_link: z.url({ message: "Enter the map link (https://…)", protocol: /^https?$/ }),
  status: z.enum(["details_needed", "ready_to_onboard", "onboarded"], { message: "Choose the status" }),
});

export async function updateCredential(_: ActionState, form: FormData): Promise<ActionState> {
  const p = credentialSchema.safeParse({
    contact_name: str(form, "contact_name"), email: str(form, "email"), phone: str(form, "phone"),
    map_link: str(form, "map_link"), status: str(form, "status") || undefined,
  });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("partner_credentials").select("has_password").eq("id", str(form, "id")).maybeSingle();
  const password = form.get("password");
  const hasNew = typeof password === "string" && password.length > 0;
  if (cur && !cur.has_password && !hasNew) return { error: "Enter the partner's password." };
  const { error, count } = await supabase.from("partner_credentials").update(p.data, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You can't edit this partner." };
  if (hasNew) {
    const r = await supabase.rpc("set_partner_password", { p_credential: str(form, "id"), p_password: password });
    if (r.error) return { error: friendlyError(r.error) };
  }
  refresh();
  return { ok: true, message: "Saved." };
}

/** Returns one password to the Technology head / a Super Admin (the database logs the view). */
export async function revealPassword(credentialId: string): Promise<{ password?: string; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_partner_password", { p_credential: credentialId });
  if (error) return { error: friendlyError(error) };
  return { password: data as string };
}
