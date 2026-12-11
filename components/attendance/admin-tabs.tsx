import { PillTabs } from "@/components/ui/pill-tabs";
import { createClient } from "@/lib/supabase/server";

/** The Attendance section's tabs (Super Admins), with the number of requests waiting. */
export async function AttendanceTabs({ active }: { active: "/attendance" | "/attendance/month" | "/attendance/requests" | "/attendance/settings" }) {
  const supabase = await createClient();
  const { count } = await supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
  return (
    <PillTabs active={active} className="mb-5" tabs={[
      { href: "/attendance", label: "Mark attendance" },
      { href: "/attendance/month", label: "Monthly register" },
      { href: "/attendance/requests", label: "Leave & WFH requests", count: count ?? 0 },
      { href: "/attendance/settings", label: "Holidays & weekly off" },
    ]} />
  );
}
