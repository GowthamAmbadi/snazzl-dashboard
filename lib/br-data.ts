import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { BrandList } from "@/lib/br";
import { getPeople } from "@/lib/queries";
import { requireViewer, type Viewer } from "@/lib/viewer";

/** Context for every BR page. Managers = Super Admin or the BR head. Members see only their lists (RLS). */
export async function brContext(opts: { managersOnly?: boolean } = {}) {
  const v = await requireViewer();
  const dept = v.departments.find((d) => d.kind === "business_relations");
  const isManager = v.isSuperAdmin || (!!dept && v.headOf.includes(dept.id));
  const isMember = !!dept && v.memberships.some((m) => m.department_id === dept.id);
  if (!dept || (!isManager && !isMember)) redirect("/my-day");
  if (opts.managersOnly && !isManager) redirect("/br/brands");
  const supabase = await createClient();
  const [{ data: lists }, { data: listMembers }, people] = await Promise.all([
    supabase.from("brand_lists").select("id, name").order("name"),
    supabase.from("brand_list_members").select("list_id, user_id"),
    getPeople(supabase),
  ]);
  return { v, dept, isManager, supabase, lists: (lists ?? []) as BrandList[], listMembers: (listMembers ?? []) as { list_id: string; user_id: string }[], people };
}

export function isBrManager(v: Viewer): boolean {
  const dept = v.departments.find((d) => d.kind === "business_relations");
  return v.isSuperAdmin || (!!dept && v.headOf.includes(dept.id));
}
