import Link from "next/link";
import { CalendarOff, ChevronLeft, ChevronRight } from "lucide-react";
import { CancelLeaveButton } from "@/components/attendance/leave-buttons";
import { LeaveForm } from "@/components/attendance/leave-form";
import { CellBox, RegisterLegend } from "@/components/attendance/register";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SlideOver } from "@/components/ui/slide-over";
import {
  ATTENDANCE, ATTENDANCE_ORDER, REQUEST_STATUS, cellFor, dayCount, dayOfWeek, isMonth, monthDates, monthLabel, requestDates, requestDays,
  requestTitle, shiftMonth, totalsFor, type AttendanceMark, type LeaveRequest,
} from "@/lib/attendance";
import { getLeaveSettings } from "@/lib/attendance-data";
import { todayIST } from "@/lib/format";
import { isTeamMember } from "@/lib/nav";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";

export const metadata = { title: "Leave & WFH" };

/** Everyone: apply for leave or work from home, follow requests, see your own attendance. */
export default async function LeavePage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const today = todayIST();
  const thisMonth = today.slice(0, 7);
  const month = isMonth(sp.m) ? sp.m : thisMonth;
  const days = monthDates(month);
  const supabase = await createClient();
  const [{ data: reqRows }, { data: markRows }, settings] = await Promise.all([
    supabase.from("leave_requests").select("*").eq("user_id", v.id).order("start_date", { ascending: false }).limit(100),
    supabase.from("attendance").select("user_id, day, status, marked_by, marked_at").eq("user_id", v.id).gte("day", days[0]).lte("day", days[days.length - 1]),
    getLeaveSettings(supabase),
  ]);
  const requests = (reqRows ?? []) as LeaveRequest[];
  const open = requests.filter((r) => r.status === "pending" || (r.status === "approved" && r.end_date >= today));
  const past = requests.filter((r) => !open.includes(r)).slice(0, 30);
  const approved = requests.filter((r) => r.status === "approved");
  const markMap = new Map(((markRows ?? []) as AttendanceMark[]).map((m) => [`${m.user_id}|${m.day}`, m]));
  const cells = days.map((d) => cellFor(v.id, d, today, { markMap, approvedBy: new Map([[v.id, approved]]), weekOff: settings.weekOff, holidayMap: settings.holidayMap }));
  const totals = totalsFor(cells, days, today);
  const lead = (dayOfWeek(days[0]) + 6) % 7; // Monday-first calendar
  const year = today.slice(0, 4);
  const upcomingHolidays = settings.holidays.filter((h) => h.day >= today).slice(0, 4);

  const row = (r: LeaveRequest) => {
    const canCancel = r.status === "pending" || (r.status === "approved" && r.start_date > today);
    return (
      <li key={r.id} className="px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-sm font-medium text-slate-900">{requestTitle(r)}</p>
            <p className="text-xs text-slate-500">{requestDates(r, year)} · {dayCount(requestDays(r, settings.weekOff, settings.holidayMap))}{r.reason ? ` · ${r.reason}` : ""}</p>
          </div>
          <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
          {canCancel && <CancelLeaveButton id={r.id} label="Cancel" />}
        </div>
        {r.status === "rejected" && r.decision_note && <p className="mt-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">Rejected: {r.decision_note}</p>}
      </li>
    );
  };

  return (
    <>
      <PageHeader title={isTeamMember(v) ? "My work" : "Leave & WFH"}
        description="Apply for leave or to work from home. A Super Admin approves it and you get a notification."
        actions={
          <SlideOver label="Apply for leave or WFH" title="Apply for leave or WFH" description="A Super Admin approves it; you'll get a notification.">
            <LeaveForm today={today} weekOff={settings.weekOff} holidays={settings.holidays.map((h) => [h.day, h.name])} />
          </SlideOver>
        } />
      <MyWorkTabs v={v} active="/leave" />
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-[18px]">
          <Card>
            <CardHeader title="Your requests" description={open.length ? `${open.length} open` : undefined} />
            {open.length ? <ul className="divide-y divide-slate-100">{open.map(row)}</ul>
              : <EmptyState icon={CalendarOff} compact title="No open requests" description="Need a day off or to work from home? Use the button above." />}
          </Card>
          {past.length > 0 && (
            <Card>
              <CardHeader title="Earlier" />
              <ul className="divide-y divide-slate-100">{past.map(row)}</ul>
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-[18px]">
          <Card>
            <CardHeader title={`Your attendance · ${monthLabel(month)}`}
              action={
                <div className="flex items-center gap-1.5">
                  <Link href={`/leave?m=${shiftMonth(month, -1)}`} className={buttonClass("secondary", "sm", "w-8 px-0")} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
                  <Link href={`/leave?m=${shiftMonth(month, 1)}`} className={buttonClass("secondary", "sm", "w-8 px-0")} aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
                </div>
              } />
            <CardBody>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-500">
                {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}
                {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
                {days.map((d, i) => (
                  <div key={d} className="flex flex-col items-center gap-0.5">
                    <span className={d === today ? "font-semibold text-accent-700" : ""}>{Number(d.slice(8, 10))}</span>
                    <CellBox cell={cells[i]} />
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[13px] text-slate-600">
                {ATTENDANCE_ORDER.filter((s) => totals[s]).map((s) => `${totals[s]} ${ATTENDANCE[s].label.toLowerCase()}`).join(" · ") || "Nothing marked yet"}
              </p>
              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-slate-500">What the letters mean</summary>
                <div className="mt-2"><RegisterLegend /></div>
              </details>
            </CardBody>
          </Card>
          {upcomingHolidays.length > 0 && (
            <Card>
              <CardHeader title="Upcoming holidays" />
              <ul className="px-5 pb-4 text-sm">
                {upcomingHolidays.map((h) => (
                  <li key={h.day} className="flex justify-between gap-3 py-1"><span className="text-slate-900">{h.name}</span><span className="tabular-nums text-slate-500">{requestDates({ start_date: h.day, end_date: h.day, day_part: "full" }, year)}</span></li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
