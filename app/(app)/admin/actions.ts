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

/** Adds a head to a department (a department can have several). */
export async function setDepartmentHead(_: ActionState, form: FormData): Promise<ActionState> {
  const user = optStr(form, "user_id");
  if (!user) return { error: "Choose a person to make head." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_department_head", { p_department: str(form, "department_id"), p_user: user });
  if (error) return { error: friendlyError(error) };
  return done("Head added.");
}

/** Removes head powers; the person stays in the department. */
export async function removeDepartmentHead(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_department_head", { p_department: str(form, "department_id"), p_user: str(form, "user_id") });
  if (error) return { error: friendlyError(error) };
  return done("Head removed.");
}

// ---------- Invitations ----------
const inviteSchema = z.object({
  email: z.email("Enter a valid email").transform((e) => e.toLowerCase()),
  full_name: z.string().max(120).default(""),
  department_id: z.uuid().nullable(),
  is_head: z.boolean(),
  department_ids: z.array(z.uuid()).default([]),
  head_department_ids: z.array(z.uuid()).default([]),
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
    const depts = [...new Set([...r.department_ids, ...(r.department_id ? [r.department_id] : [])])];
    for (const dept of depts) {
      const { error } = await supabase.from("department_members").upsert({ user_id: uid, department_id: dept }, { onConflict: "user_id,department_id" });
      if (error) return { error: friendlyError(error) };
      if (r.head_department_ids.includes(dept) || (dept === r.department_id && r.is_head)) {
        await supabase.rpc("set_department_head", { p_department: dept, p_user: uid });
      }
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
    department_id: null,
    is_head: false,
    ...pickedDepartments(form),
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

/** The department picker posts `dept` (each chosen department) and `head` (each one they head). */
function pickedDepartments(form: FormData) {
  const ids = (key: string) => [...new Set(form.getAll(key).map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)))];
  const department_ids = ids("dept");
  return { department_ids, head_department_ids: ids("head").filter((h) => department_ids.includes(h)) };
}

// ---------- People ----------
export async function updatePersonAccess(_: ActionState, form: FormData): Promise<ActionState> {
  const userId = str(form, "user_id");
  const { department_ids: want, head_department_ids: wantHead } = pickedDepartments(form);
  const supabase = await createClient();

  // Departments: a person may belong to several, and head any of them.
  const { data: current } = await supabase.from("department_members").select("department_id, is_head").eq("user_id", userId);
  for (const m of current ?? []) {
    if (!want.includes(m.department_id)) {
      const { error } = await supabase.from("department_members").delete().eq("user_id", userId).eq("department_id", m.department_id);
      if (error) return { error: friendlyError(error) };
    }
  }
  for (const dept of want) {
    const cur = (current ?? []).find((m) => m.department_id === dept);
    const head = wantHead.includes(dept);
    if (head && !cur?.is_head) {
      // Makes them a head (adding them if needed); other heads of the department stay.
      const { error } = await supabase.rpc("set_department_head", { p_department: dept, p_user: userId });
      if (error) return { error: friendlyError(error) };
    } else if (!cur) {
      const { error } = await supabase.from("department_members").insert({ user_id: userId, department_id: dept });
      if (error) return { error: friendlyError(error) };
    } else if (!head && cur.is_head) {
      const { error } = await supabase.from("department_members").update({ is_head: false }).eq("user_id", userId).eq("department_id", dept);
      if (error) return { error: friendlyError(error) };
    }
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
