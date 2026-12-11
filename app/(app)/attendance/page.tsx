import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AttendanceSheet, type SheetRow } from "@/components/attendance/attendance-sheet";
import { AttendanceTabs } from "@/components/attendance/admin-tabs";
import { Card, CardHeader } from "@/components/ui/card";
import { DateField } from "@/components/ui/date-field";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/button";
import { isDate, offReason, plannedStatus, requestTitle, type AttendanceMark, type LeaveRequest } from "@/lib/attendance";
import { getLeaveSettings } from "@/lib/attendance-data";
import { addDays, todayIST } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { DepartmentMember, Profile } from "@/lib/types";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Attendance" };

const longDate = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Super Admins mark one day's attendance for everyone; approved leave and WFH are pre-filled. */
export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const v = await requireSuperAdmin();
  const sp = await searchParams;
  const today = todayIST();
  const date = isDate(sp.date) && sp.date <= today ? sp.date : today;
  const supabase = await createClient();
  const [{ data: profiles }, { data: members }, { data: marks }, { data: approved }, settings] = await Promise.all([
    supabase.from("profiles").select("*").eq("active", true).order("full_name"),
    supabase.from("department_members").select("user_id, department_id, is_head"),
    supabase.from("attendance").select("user_id, day, status, marked_by, marked_at").eq("day", date),
    supabase.from("leave_requests").select("*").eq("status", "approved").lte("start_date", date).gte("end_date", date),
    getLeaveSettings(supabase),
  ]);
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const deptsOf = (uid: string) => ((members ?? []) as DepartmentMember[]).filter((m) => m.user_id === uid).map((m) => deptName.get(m.department_id)).filter(Boolean).join(", ");
  const saved = new Map(((marks ?? []) as AttendanceMark[]).map((m) => [m.user_id, m.status]));
  const approvedList = (approved ?? []) as LeaveRequest[];
  const rows: SheetRow[] = ((profiles ?? []) as Profile[])
    .map((p) => {
      const mine = approvedList.filter((r) => r.user_id === p.id);
      const planned = plannedStatus(mine, date);
      return {
        id: p.id, name: displayName(p), departments: deptsOf(p.id), saved: saved.get(p.id) ?? null,
        planned: planned ? { status: planned, label: mine.map((r) => requestTitle(r) + (r.day_part !== "full" ? ` (${r.day_part === "first_half" ? "first" : "second"} half)` : "")).join(" + ") } : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const off = offReason(date, settings.weekOff, settings.holidayMap);
  const nice = longDate.format(new Date(date + "T00:00:00Z"));
  const markedCount = saved.size;

  return (
    <>
      <PageHeader title="Attendance" description="Mark the day for everyone at once. Approved leave and work from home are filled in for you." />
      <AttendanceTabs active="/attendance" />
      <Card className="mb-[18px]">
        <CardHeader
          title={date === today ? `Today · ${nice}` : nice}
          description={markedCount ? `Saved for ${markedCount} of ${rows.length} people` : "Nothing saved for this day yet"}
          action={
            <div className="flex flex-wrap items-start gap-2">
              <Link href={`/attendance?date=${addDays(date, -1)}`} className={buttonClass("secondary", "sm", "w-8 px-0")} aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></Link>
              {date < today
                ? <Link href={`/attendance?date=${addDays(date, 1)}`} className={buttonClass("secondary", "sm", "w-8 px-0")} aria-label="Next day"><ChevronRight className="h-4 w-4" /></Link>
                : <span className={buttonClass("secondary", "sm", "w-8 px-0 opacity-40")} aria-hidden><ChevronRight className="h-4 w-4" /></span>}
              {date !== today && <Link href="/attendance" className={buttonClass("secondary", "sm")}>Today</Link>}
              <form action="/attendance" className="flex items-start gap-1.5">
                <DateField name="date" label="Go to date" value="" today={today} max={today} className="w-32 [&_input]:h-8" />
                <button type="submit" className={buttonClass("ghost", "sm")}>Go</button>
              </form>
            </div>
          } />
        {off && (
          <p className="mx-5 mb-3 rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-600">
            {settings.holidayMap.has(date) ? `Holiday: ${off}.` : `${off} is a weekly off.`} Nobody is pre-selected; mark only people who worked.
          </p>
        )}
        {rows.length
          ? <AttendanceSheet key={date} date={date} rows={rows} offDay={off} />
          : <EmptyState compact title="No active people" description="Invite people from People & access first." />}
      </Card>
    </>
  );
}
