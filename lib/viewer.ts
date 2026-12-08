import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Department, DepartmentMember, Profile } from "@/lib/types";

export interface Viewer {
  id: string;
  profile: Profile;
  isSuperAdmin: boolean;
  isFinance: boolean;
  /** Departments the viewer belongs to. */
  memberships: DepartmentMember[];
  /** Department ids the viewer heads. */
  headOf: string[];
  departments: Department[];
  setupComplete: boolean;
}

/** The signed-in user and their roles, loaded once per request. UI hints only: RLS decides. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return null;

  const [profileRes, membersRes, rolesRes, deptRes, settingsRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", uid).maybeSingle<Profile>(),
    supabase.from("department_members").select("user_id, department_id, is_head").eq("user_id", uid),
    supabase.from("user_roles").select("role").eq("user_id", uid),
    supabase.from("departments").select("*").order("name"),
    supabase.from("app_settings").select("setup_completed_at").maybeSingle(),
  ]);
  const profile = profileRes.data;
  if (!profile) return null;

  const memberships = (membersRes.data ?? []) as DepartmentMember[];
  return {
    id: uid,
    profile,
    isSuperAdmin: profile.is_super_admin && profile.active,
    isFinance: (rolesRes.data ?? []).some((r) => r.role === "finance"),
    memberships,
    headOf: memberships.filter((m) => m.is_head).map((m) => m.department_id),
    departments: (deptRes.data ?? []) as Department[],
    setupComplete: Boolean(settingsRes.data?.setup_completed_at),
  };
});

/** For pages: returns the viewer or sends them to sign in. */
export async function requireViewer(): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect("/login");
  if (!v.profile.active) redirect("/login?error=inactive");
  return v;
}

export async function requireSuperAdmin(): Promise<Viewer> {
  const v = await requireViewer();
  if (!v.isSuperAdmin) redirect("/");
  return v;
}

/** Super Admin or head of this department. */
export function canManageDepartment(v: Viewer, departmentId: string): boolean {
  return v.isSuperAdmin || v.headOf.includes(departmentId);
}

export function isHead(v: Viewer): boolean {
  return v.headOf.length > 0;
}

/** Team Member = not Super Admin, not head, not Finance. */
export function isTeamMemberOnly(v: Viewer): boolean {
  return !v.isSuperAdmin && !isHead(v) && !v.isFinance;
}

export function displayName(p: Pick<Profile, "full_name" | "email"> | null | undefined): string {
  if (!p) return "Unassigned";
  return p.full_name?.trim() || p.email.split("@")[0];
}
