import "server-only";
import { todayIST } from "@/lib/format";
import { dobBounds } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import type { ProfileFormValues } from "@/components/profile/profile-form";
import type { Viewer } from "@/lib/viewer";

/** The signed-in person's own profile, ready for the form. */
export async function ownProfileForm(v: Viewer): Promise<{ values: ProfileFormValues; dobMin: string; dobMax: string }> {
  const supabase = await createClient();
  const { data } = await supabase.from("profile_private").select("date_of_birth").eq("user_id", v.id).maybeSingle();
  const depts = v.departments.filter((d) => v.memberships.some((m) => m.department_id === d.id)).map((d) => d.name);
  const p = v.profile;
  return {
    values: {
      full_name: p.full_name ?? "", job_title: p.job_title ?? "", work_phone: p.work_phone ?? "", bio: p.bio ?? "",
      date_of_birth: data?.date_of_birth ?? "", email: p.email, avatar_url: p.avatar_url ?? null,
      department: depts.length ? depts.join(", ") : v.isSuperAdmin ? "All departments (Super Admin)" : "Not assigned yet",
    },
    ...(({ min, max }) => ({ dobMin: min, dobMax: max }))(dobBounds(todayIST())),
  };
}
