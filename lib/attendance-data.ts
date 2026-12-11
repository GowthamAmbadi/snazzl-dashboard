import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AttendanceMark, Holiday, LeaveRequest } from "@/lib/attendance";
import { monthDates } from "@/lib/attendance";
import type { DepartmentMember, Profile } from "@/lib/types";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** Weekly off days and holidays (everyone can read these). */
export async function getLeaveSettings(supabase: Supa) {
  const [{ data: s }, { data: h }] = await Promise.all([
    supabase.from("app_settings").select("week_off").maybeSingle(),
    supabase.from("holidays").select("day, name").order("day"),
  ]);
  const holidays = (h ?? []) as Holiday[];
  return {
    weekOff: ((s?.week_off as number[] | undefined) ?? [0]).map(Number),
    holidays,
    holidayMap: new Map(holidays.map((x) => [x.day, x.name])),
  };
}

/**
 * Everything for one month's register, as the signed-in user may see it (RLS applies):
 * people (active, plus anyone with marks that month), departments, marks and approved
 * leave/WFH overlapping the month.
 */
export async function getMonthRegister(supabase: Supa, month: string) {
  const days = monthDates(month);
  const from = days[0], to = days[days.length - 1];
  const [{ data: profiles }, { data: members }, { data: marks }, { data: requests }, settings] = await Promise.all([
    supabase.from("profiles").select("*").order("full_name"),
    supabase.from("department_members").select("user_id, department_id, is_head"),
    supabase.from("attendance").select("user_id, day, status, marked_by, marked_at").gte("day", from).lte("day", to),
    supabase.from("leave_requests").select("*").eq("status", "approved").lte("start_date", to).gte("end_date", from),
    getLeaveSettings(supabase),
  ]);
  const markList = (marks ?? []) as AttendanceMark[];
  const withMarks = new Set(markList.map((m) => m.user_id));
  const people = ((profiles ?? []) as Profile[]).filter((p) => p.active || withMarks.has(p.id));
  const markMap = new Map(markList.map((m) => [`${m.user_id}|${m.day}`, m]));
  const approved = (requests ?? []) as LeaveRequest[];
  const approvedBy = new Map<string, LeaveRequest[]>();
  for (const r of approved) approvedBy.set(r.user_id, [...(approvedBy.get(r.user_id) ?? []), r]);
  return { days, from, to, people, members: (members ?? []) as DepartmentMember[], markMap, approved, approvedBy, ...settings };
}
