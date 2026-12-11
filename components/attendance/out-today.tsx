import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { offReason, requestTitle, type LeaveRequest } from "@/lib/attendance";
import { getLeaveSettings } from "@/lib/attendance-data";
import { todayIST } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { displayName } from "@/lib/viewer";
import type { Profile } from "@/lib/types";

/** Overview card for Super Admins: who is on leave or working from home today. */
export async function OutTodayCard() {
  const today = todayIST();
  const supabase = await createClient();
  const [{ data: rows }, { count: pending }, { count: marked }, { data: profiles }, settings] = await Promise.all([
    supabase.from("leave_requests").select("*").eq("status", "approved").lte("start_date", today).gte("end_date", today),
    supabase.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("attendance").select("user_id", { count: "exact", head: true }).eq("day", today),
    supabase.from("profiles").select("id, full_name, email, active"),
    getLeaveSettings(supabase),
  ]);
  const who = new Map(((profiles ?? []) as Pick<Profile, "id" | "full_name" | "email" | "active">[]).map((p) => [p.id, p]));
  const out = ((rows ?? []) as LeaveRequest[]).filter((r) => who.get(r.user_id)?.active)
    .sort((a, b) => a.kind.localeCompare(b.kind) || displayName(who.get(a.user_id)).localeCompare(displayName(who.get(b.user_id))));
  const off = offReason(today, settings.weekOff, settings.holidayMap);
  const note = [
    off ? (settings.holidayMap.has(today) ? `Holiday: ${off}` : `${off}: weekly off`) : marked ? `Attendance marked for ${marked}` : "Attendance not marked yet",
    pending ? `${pending} request${pending === 1 ? "" : "s"} waiting` : "",
  ].filter(Boolean).join(" · ");

  return (
    <Card className="mb-[18px]">
      <CardHeader title="Out today" description={note}
        action={
          <div className="flex items-center gap-3 text-[13px]">
            {!!pending && <Link href="/attendance/requests" className="text-accent-700 hover:underline">Requests</Link>}
            <Link href="/attendance" className="text-accent-700 hover:underline">Attendance</Link>
          </div>
        } />
      {out.length ? (
        <ul className="flex flex-wrap gap-2 px-5 pb-5">
          {out.map((r) => (
            <li key={r.id}>
              <Badge tone={r.kind === "wfh" ? "blue" : "violet"} className="py-1 text-[13px]">
                <span className="font-medium">{displayName(who.get(r.user_id))}</span>
                <span className="opacity-80">· {r.kind === "wfh" ? "WFH" : requestTitle(r).replace("Leave · ", "")}{r.day_part !== "full" ? ` (${r.day_part === "first_half" ? "1st" : "2nd"} half)` : ""}</span>
              </Badge>
            </li>
          ))}
        </ul>
      ) : <p className="px-5 pb-5 text-[13px] text-slate-500">Everyone is in the office today.</p>}
    </Card>
  );
}
