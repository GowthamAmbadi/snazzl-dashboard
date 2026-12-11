import { CircleCheck } from "lucide-react";
import { AttendanceTabs } from "@/components/attendance/admin-tabs";
import { CancelLeaveButton, LeaveDecideButtons } from "@/components/attendance/leave-buttons";
import { LeaveForm } from "@/components/attendance/leave-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SlideOver } from "@/components/ui/slide-over";
import { REQUEST_STATUS, dayCount, requestDates, requestDays, requestTitle, type LeaveRequest } from "@/lib/attendance";
import { getLeaveSettings } from "@/lib/attendance-data";
import { addDays, formatDateTime, todayIST } from "@/lib/format";
import { getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Leave & WFH requests" };

/** Super Admins approve or reject requests, see who is off next, and record leave for someone. */
export default async function LeaveRequestsPage() {
  const v = await requireSuperAdmin();
  const today = todayIST();
  const supabase = await createClient();
  const since = addDays(today, -45);
  const [{ data: pendingRows }, { data: upcomingRows }, { data: recentRows }, people, settings] = await Promise.all([
    supabase.from("leave_requests").select("*").eq("status", "pending").order("start_date"),
    supabase.from("leave_requests").select("*").eq("status", "approved").gte("end_date", today).order("start_date").limit(100),
    supabase.from("leave_requests").select("*").in("status", ["approved", "rejected", "cancelled"]).lt("end_date", today).gte("end_date", since)
      .order("start_date", { ascending: false }).limit(100),
    getPeople(supabase),
    getLeaveSettings(supabase),
  ]);
  const year = today.slice(0, 4);
  const name = (id: string | null) => (id ? displayName(people.byId.get(id)) : "");
  const days = (r: LeaveRequest) => dayCount(requestDays(r, settings.weekOff, settings.holidayMap));
  const pending = (pendingRows ?? []) as LeaveRequest[];
  const upcoming = (upcomingRows ?? []) as LeaveRequest[];
  const recent = ((recentRows ?? []) as LeaveRequest[]).filter((r) => r.status !== "cancelled" || r.decided_by);
  const active = people.list.filter((p) => p.active).map((p) => ({ id: p.id, name: displayName(p) })).sort((a, b) => a.name.localeCompare(b.name));

  const row = (r: LeaveRequest, mode: "decide" | "upcoming" | "past") => (
    <li key={r.id} className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-medium text-slate-900">
            {name(r.user_id)} <span className="font-normal text-slate-500">· {requestTitle(r)}</span>
          </p>
          <p className="text-xs text-slate-500">
            {requestDates(r, year)} · {days(r)}
            {mode === "decide" && ` · asked ${formatDateTime(r.created_at)}`}
            {mode !== "decide" && r.decided_by && ` · ${r.status === "rejected" ? "rejected" : "approved"} by ${name(r.decided_by)}`}
          </p>
          {r.reason && <p className="mt-1 text-[13px] text-slate-700">{r.leave_type === "other" ? "For: " : "Note: "}{r.reason}</p>}
          {r.status === "rejected" && r.decision_note && <p className="mt-1 text-xs text-red-700">Rejected: {r.decision_note}</p>}
        </div>
        {mode === "decide"
          ? (r.user_id === v.id ? <span className="text-xs text-slate-400">Your own request: another Super Admin decides</span> : <LeaveDecideButtons id={r.id} />)
          : mode === "upcoming"
            ? <div className="flex items-center gap-2"><Badge tone={r.start_date <= today ? "accent" : "green"}>{r.start_date <= today ? "On now" : "Approved"}</Badge><CancelLeaveButton id={r.id} label="Cancel" /></div>
            : <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>}
      </div>
    </li>
  );

  return (
    <>
      <PageHeader title="Attendance" description="Leave and work-from-home requests. Only Super Admins decide; nobody decides their own."
        actions={
          <SlideOver label="Record leave for someone" variant="secondary" title="Record leave or WFH" description="For someone who couldn't apply themselves. It's approved at once and they're notified.">
            <LeaveForm today={today} weekOff={settings.weekOff} holidays={settings.holidays.map((h) => [h.day, h.name])} people={active} />
          </SlideOver>
        } />
      <AttendanceTabs active="/attendance/requests" />
      <Card className="mb-[18px]">
        <CardHeader title={`Waiting for a decision (${pending.length})`} />
        {pending.length ? <ul className="divide-y divide-slate-100">{pending.map((r) => row(r, "decide"))}</ul>
          : <EmptyState icon={CircleCheck} compact title="Nothing waiting" description="New requests appear here, and you get a notification." />}
      </Card>
      <Card className="mb-[18px]">
        <CardHeader title="Approved: on now and coming up" description={upcoming.length ? undefined : "Nobody has approved leave or WFH coming up."} />
        {upcoming.length > 0 && <ul className="divide-y divide-slate-100">{upcoming.map((r) => row(r, "upcoming"))}</ul>}
      </Card>
      {recent.length > 0 && (
        <Card>
          <CardHeader title="Past 45 days" />
          <ul className="divide-y divide-slate-100">{recent.map((r) => row(r, "past"))}</ul>
        </Card>
      )}
    </>
  );
}
