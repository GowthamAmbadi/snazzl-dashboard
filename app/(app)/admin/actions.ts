"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";
import { slugify } from "@/lib/format";

function done(message?: string): ActionState {
  revalidatePath("/", "layout");
  return { ok: true, message };
}

async function companyDomain(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase.from("app_settings").select("company_domain").maybeSingle();
  return (data?.company_domain as string | null)?.toLowerCase() ?? null;
}

// ---------- Settings ----------
export async function saveCompanySettings(_: ActionState, form: FormData): Promise<ActionState> {
  const domain = str(form, "company_domain").toLowerCase().replace(/^@/, "");
  if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return { error: "Enter a domain like snazzl.in" };
  const supabase = await createClient();
  const { error } = await supabase.from("app_settings")
    .update({ company_name: str(form, "company_name") || "Snazzl.", company_domain: domain || null, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) return { error: friendlyError(error) };
  return done("Saved.");
}

export async function completeSetup(): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_setup");
  if (error) return { error: friendlyError(error) };
  return done();
}

// ---------- Departments ----------
export async function createDepartment(_: ActionState, form: FormData): Promise<ActionState> {
  const name = str(form, "name");
  if (!name) return { error: "Enter a name" };
  const supabase = await createClient();
  const { error } = await supabase.from("departments").insert({
    name, slug: slugify(name), uses_projects: form.get("uses_projects") === "on",
    kind: form.get("business_relations") === "on" ? "business_relations" : "standard",
  });
  if (error) return { error: friendlyError(error) };
  return done(`${name} added.`);
}

/** Setup: create several departments at once (rows posted as name[i], projects[i], br[i]). */
export async function createDepartmentsBulk(_: ActionState, form: FormData): Promise<ActionState> {
  const names = form.getAll("name").map(String);
  const rows = names.map((name, i) => ({
    name: name.trim(),
    slug: slugify(name),
    uses_projects: form.get(`uses_projects_${i}`) === "on",
    kind: form.get(`br_${i}`) === "on" ? "business_relations" : "standard",
    include: form.get(`include_${i}`) === "on",
  })).filter((r) => r.include && r.name);
  if (!rows.length) return { error: "Choose at least one department." };
  const supabase = await createClient();
  const { error } = await supabase.from("departments").insert(rows.map((r) => ({ name: r.name, slug: r.slug, uses_projects: r.uses_projects, kind: r.kind })));
  if (error) return { error: friendlyError(error) };
  return done(`${rows.length} departments created.`);
}

export async function renameDepartment(_: ActionState, form: FormData): Promise<ActionState> {
  const name = str(form, "name");
  if (!name) return { error: "Enter a name" };
  const supabase = await createClient();
  const { error, count } = await supabase.from("departments")
    .update({ name, slug: slugify(name), uses_projects: form.get("uses_projects") === "on" }, { count: "exact" })
    .eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You don't have permission to do that." };
  return done("Saved.");
}

export async function setDepartmentHead(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_department_head", { p_department: str(form, "department_id"), p_user: optStr(form, "user_id") });
  if (error) return { error: friendlyError(error) };
  return done("Head updated.");
}

// ---------- Invitations ----------
const inviteSchema = z.object({
  email: z.email("Enter a valid email").transform((e) => e.toLowerCase()),
  full_name: z.string().max(120).default(""),
  department_id: z.uuid().nullable(),
  is_head: z.boolean(),
  roles: z.array(z.literal("finance")),
  make_super_admin: z.boolean(),
});

async function insertInvites(rows: z.input<typeof inviteSchema>[]): Promise<ActionState> {
  const parsed = z.array(inviteSchema).safeParse(rows);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { error: rows.length > 1 ? `Row ${Number(i.path[0]) + 1}: ${i.message}` : i.message };
  }
  const supabase = await createClient();
  const domain = await companyDomain(supabase);
  const wrong = parsed.data.find((r) => domain && !r.email.endsWith("@" + domain));
  if (wrong) return { error: `${wrong.email} is not a @${domain} address.` };

  // People who already have an account get their access updated instead.
  const { data: existing } = await supabase.from("profiles").select("id, email").in("email", parsed.data.map((r) => r.email));
  const known = new Map((existing ?? []).map((p) => [p.email as string, p.id as string]));
  const fresh = parsed.data.filter((r) => !known.has(r.email));
  if (fresh.length) {
    const { error } = await supabase.from("invitations").upsert(fresh, { onConflict: "email" });
    if (error) return { error: friendlyError(error) };
  }
  for (const r of parsed.data.filter((x) => known.has(x.email))) {
    const uid = known.get(r.email)!;
    if (r.department_id) {
      const { error } = await supabase.from("department_members").upsert({ user_id: uid, department_id: r.department_id }, { onConflict: "user_id,department_id" });
      if (error) return { error: friendlyError(error) };
      if (r.is_head) await supabase.rpc("set_department_head", { p_department: r.department_id, p_user: uid });
    }
    if (r.roles.includes("finance")) await supabase.from("user_roles").upsert({ user_id: uid, role: "finance" });
  }
  const updated = parsed.data.length - fresh.length;
  return done(`${fresh.length} invited${updated ? `, ${updated} existing ${updated === 1 ? "person" : "people"} updated` : ""}. They can now sign in with Google.`);
}

export async function invitePerson(_: ActionState, form: FormData): Promise<ActionState> {
  return insertInvites([{
    email: str(form, "email"),
    full_name: str(form, "full_name"),
    department_id: optStr(form, "department_id"),
    is_head: form.get("is_head") === "on",
    roles: form.get("finance") === "on" ? ["finance"] : [],
    make_super_admin: form.get("super_admin") === "on",
  }]);
}

/** Fast entry: rows posted as JSON [{email, full_name, department_id, is_head, finance}]. */
export async function invitePeopleBulk(_: ActionState, form: FormData): Promise<ActionState> {
  let rows: Record<string, unknown>[];
  try { rows = JSON.parse(str(form, "rows") || "[]"); } catch { return { error: "Could not read the rows." }; }
  rows = rows.filter((r) => String(r.email ?? "").trim());
  if (!rows.length) return { error: "Add at least one email." };
  return insertInvites(rows.map((r) => ({
    email: String(r.email).trim(),
    full_name: String(r.full_name ?? "").trim(),
    department_id: (r.department_id as string) || null,
    is_head: Boolean(r.is_head),
    roles: r.finance ? ["finance"] : [],
    make_super_admin: false,
  })));
}

export async function revokeInvite(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("invitations").delete().eq("id", str(form, "id")).is("accepted_at", null);
  if (error) return { error: friendlyError(error) };
  return done("Invitation withdrawn.");
}

// ---------- People ----------
export async function updatePersonAccess(_: ActionState, form: FormData): Promise<ActionState> {
  const userId = str(form, "user_id");
  const departmentId = optStr(form, "department_id");
  const supabase = await createClient();

  // Department (one primary department per person).
  const { data: current } = await supabase.from("department_members").select("department_id, is_head").eq("user_id", userId);
  const keep = (current ?? []).find((m) => m.department_id === departmentId);
  for (const m of current ?? []) {
    if (m.department_id !== departmentId) {
      const { error } = await supabase.from("department_members").delete().eq("user_id", userId).eq("department_id", m.department_id);
      if (error) return { error: friendlyError(error) };
    }
  }
  if (departmentId && !keep) {
    const { error } = await supabase.from("department_members").insert({ user_id: userId, department_id: departmentId });
    if (error) return { error: friendlyError(error) };
  }
  const wantHead = form.get("is_head") === "on";
  if (departmentId && wantHead !== Boolean(keep?.is_head)) {
    const { error } = wantHead
      ? await supabase.rpc("set_department_head", { p_department: departmentId, p_user: userId })
      : await supabase.from("department_members").update({ is_head: false }).eq("user_id", userId).eq("department_id", departmentId);
    if (error) return { error: friendlyError(error) };
  }

  // Finance role.
  const finance = form.get("finance") === "on";
  const { error: rErr } = finance
    ? await supabase.from("user_roles").upsert({ user_id: userId, role: "finance" })
    : await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", "finance");
  if (rErr) return { error: friendlyError(rErr) };

  // Super Admin and active flags.
  const { error: pErr } = await supabase.from("profiles")
    .update({ is_super_admin: form.get("super_admin") === "on", active: form.get("active") === "on" })
    .eq("id", userId);
  if (pErr) return { error: friendlyError(pErr) };
  return done("Access updated.");
}
