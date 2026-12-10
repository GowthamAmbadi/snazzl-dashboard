import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { BrandList } from "@/lib/br";
import { getPeople } from "@/lib/queries";
import { displayName, requireViewer, type Viewer } from "@/lib/viewer";

/**
 * Context for every BR page. Managers = Super Admin or a BR head: they see everything.
 * BR team members see the same pages, but the database returns only their own brands.
 */
export async function brContext(opts: { managersOnly?: boolean } = {}) {
  const v = await requireViewer();
  const dept = v.departments.find((d) => d.kind === "business_relations");
  const isManager = v.isSuperAdmin || (!!dept && v.headOf.includes(dept.id));
  const isMember = !!dept && v.memberships.some((m) => m.department_id === dept.id);
  if (!dept || (!isManager && !isMember)) redirect("/my-day");
  if (opts.managersOnly && !isManager) redirect("/br");
  const supabase = await createClient();
  const [{ data: lists }, { data: listMembers }, { data: brMembers }, people] = await Promise.all([
    supabase.from("brand_lists").select("id, name").order("name"),
    supabase.from("brand_list_members").select("list_id, user_id"),
    supabase.from("department_members").select("user_id, is_head").eq("department_id", dept.id),
    getPeople(supabase),
  ]);
  const lm = (listMembers ?? []) as { list_id: string; user_id: string }[];
  // The Business Relations team (active people), for the Owner field and per-person views.
  const team = ((brMembers ?? []) as { user_id: string; is_head: boolean }[])
    .map((m) => ({ ...m, person: people.byId.get(m.user_id) }))
    .filter((m) => m.person?.active)
    .map((m) => ({ id: m.user_id, name: displayName(m.person), isHead: m.is_head }))
    .sort((a, b) => a.name.localeCompare(b.name));
  /** Who owns the brands on a list (one person for new brands; older shared lists list both). */
  const ownerNames = (listId: string) => lm.filter((m) => m.list_id === listId).map((m) => displayName(people.byId.get(m.user_id))).join(", ");
  return { v, dept, isManager, supabase, lists: (lists ?? []) as BrandList[], listMembers: lm, people, team, ownerNames };
}

export function isBrManager(v: Viewer): boolean {
  const dept = v.departments.find((d) => d.kind === "business_relations");
  return v.isSuperAdmin || (!!dept && v.headOf.includes(dept.id));
}

/** Technology heads and Super Admins manage partner access (logins and passwords). */
export function canManagePartnerAccess(v: Viewer): boolean {
  return v.isSuperAdmin || v.departments.some((d) => d.uses_projects && v.headOf.includes(d.id));
}
