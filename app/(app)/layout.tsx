import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/sidebar";
import { createClient } from "@/lib/supabase/server";
import { navFor } from "@/lib/nav";
import { displayName, getViewer, isHead } from "@/lib/viewer";
import { ServiceWorkerRegister } from "@/components/push/push-settings";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  // Viewer and unread count in parallel: one round trip to the database instead of two.
  const [viewer, unread, newAnnouncements] = await Promise.all([
    getViewer(),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase.rpc("unread_announcements"),
  ]);
  if (!viewer) {
    // Signed in with Supabase but no profile: not invited (or the account was removed).
    const { data } = await supabase.auth.getClaims();
    if (data?.claims?.sub) redirect("/login?error=not_invited");
    redirect("/login");
  }
  if (!viewer.profile.active) redirect("/login?error=inactive");
  // First sign-in: fill in the profile once before using the app.
  if (!viewer.profile.profile_completed_at) redirect("/welcome");
  const count = unread.count;

  const roles: string[] = [];
  if (viewer.isSuperAdmin) roles.push("Super Admin");
  if (isHead(viewer)) {
    const names = viewer.departments.filter((d) => viewer.headOf.includes(d.id)).map((d) => d.name);
    roles.push(`Head, ${names.join(", ")}`);
  }
  if (viewer.isFinance) roles.push("Finance");
  if (!roles.length) {
    const depts = viewer.departments.filter((d) => viewer.memberships.some((m) => m.department_id === d.id)).map((d) => d.name);
    roles.push(depts.length ? depts.join(", ") : "Team member");
  }

  return (
    <AppShell
      sections={navFor(viewer, { announcements: Number(newAnnouncements.data ?? 0) })}
      unread={count ?? 0}
      user={{ name: displayName(viewer.profile), email: viewer.profile.email, avatar: viewer.profile.avatar_url, roleLabel: roles.join(" · ") }}
    >
      <ServiceWorkerRegister />
      {children}
    </AppShell>
  );
}
