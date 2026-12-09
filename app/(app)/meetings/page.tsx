import { CalendarDays, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CancelMeetingButton, DisconnectGoogleButton } from "@/components/meetings/meeting-buttons";
import { ScheduleMeetingForm } from "@/components/meetings/schedule-form";
import { googleConfigured } from "@/lib/google/calendar";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import { addDays, weekStart } from "@/lib/format";
import { buttonClass } from "@/components/ui/button";
import { todayIST } from "@/lib/format";
import { getMembers, getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Meetings" };

interface Meeting {
  id: string; organizer_id: string; title: string; description: string; starts_at: string; ends_at: string;
  status: "scheduled" | "cancelled"; meet_link: string | null; calendar_link: string | null;
}

const GOOGLE_MSG: Record<string, { tone: "ok" | "err"; text: string }> = {
  connected: { tone: "ok", text: "Google Calendar connected." },
  cancelled: { tone: "err", text: "Connection cancelled." },
  failed: { tone: "err", text: "Google didn't complete the connection. Please try again." },
  wrong_account: { tone: "err", text: "Please connect the Google account you sign in to Snazzl. with." },
  no_permission: { tone: "err", text: "Snazzl. needs permission to manage calendar events. Please allow it when Google asks." },
  not_configured: { tone: "err", text: "Google Calendar isn't set up on the server yet (see SETUP.md)." },
};

const timeFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const endFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const canSchedule = v.isSuperAdmin || isHead(v);
  const supabase = await createClient();
  const nowIso = new Date().toISOString();
  const [{ data: upcoming }, { data: past }, { data: invitees }, people, members, status] = await Promise.all([
    supabase.from("meetings").select("*").gte("ends_at", nowIso).order("starts_at").limit(50),
    supabase.from("meetings").select("*").lt("ends_at", nowIso).order("starts_at", { ascending: false }).limit(20),
    supabase.from("meeting_invitees").select("meeting_id, user_id"),
    getPeople(supabase),
    getMembers(supabase),
    canSchedule ? supabase.rpc("google_connection_status") : Promise.resolve({ data: null }),
  ]);
  const conn = (status.data as { connected: boolean; google_email: string | null }[] | null)?.[0];
  const countBy = new Map<string, number>();
  for (const i of invitees ?? []) countBy.set(i.meeting_id, (countBy.get(i.meeting_id) ?? 0) + 1);
  const msg = sp.google ? GOOGLE_MSG[sp.google] : undefined;

  // Departments the organiser may invite whole: all for the Super Admin, own for heads.
  const invitableDepts = v.departments
    .filter((d) => v.isSuperAdmin || v.headOf.includes(d.id))
    .map((d) => ({ id: d.id, name: d.name, count: members.filter((m) => m.department_id === d.id && m.user_id !== v.id && people.byId.get(m.user_id)?.active).length }));
  const deptOf = new Map<string, string>();
  for (const m of members) {
    const name = v.departments.find((d) => d.id === m.department_id)?.name;
    if (name) deptOf.set(m.user_id, deptOf.has(m.user_id) ? `${deptOf.get(m.user_id)}, ${name}` : name);
  }
  const pickable = people.list.filter((p) => p.active && p.id !== v.id).map((p) => ({ id: p.id, name: displayName(p), email: p.email, dept: deptOf.get(p.id) ?? "" }));

  const row = (m: Meeting, isPast: boolean) => {
    const cancelled = m.status === "cancelled";
    const mine = m.organizer_id === v.id;
    return (
      <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium ${cancelled ? "text-slate-400 line-through" : "text-slate-900"}`}>{m.title}</p>
          <p className="text-xs text-slate-500">
            {timeFmt.format(new Date(m.starts_at))} – {endFmt.format(new Date(m.ends_at))} IST · by {mine ? "you" : displayName(people.byId.get(m.organizer_id))}
            {countBy.get(m.id) ? ` · ${countBy.get(m.id)} invited` : ""}
          </p>
        </div>
        {cancelled ? <Badge tone="red">Cancelled</Badge> : (
          <>
            {m.meet_link && !isPast && (
              <a href={m.meet_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-accent-700">
                <Video className="h-4 w-4" />Join
              </a>
            )}
            {m.calendar_link && <a href={m.calendar_link} target="_blank" rel="noopener noreferrer" className="text-sm text-slate-600 hover:text-slate-900">Calendar</a>}
            {!isPast && (mine || v.isSuperAdmin) && <CancelMeetingButton id={m.id} />}
          </>
        )}
      </li>
    );
  };

  // "This week" strip: Monday to Friday, as in the sample.
  const monday = weekStart(todayIST());
  const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", timeZone: "UTC" });
  const hm = new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  const istDay = (ts: string) => new Date(ts).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const thisWeek = ((upcoming as Meeting[] | null) ?? []).concat(((past as Meeting[] | null) ?? [])).filter((m) => m.status === "scheduled");

  return (
    <>
      <PageHeader title="Meetings"
        description={[canSchedule ? (conn?.connected ? `Google Calendar connected (${conn.google_email})` : "Google Calendar not connected") : "Invitations also arrive in your Google Calendar",
          `${formatShort(days[0])} to ${formatShort(days[4])}`].join(" · ")}
        actions={<>
          {canSchedule && conn?.connected && <DisconnectGoogleButton />}
          <a href="https://calendar.google.com" target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "lg")}>Open Google Calendar</a>
        </>} />
      <MyWorkTabs v={v} active="/meetings" />
      {msg && <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.tone === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <Card className="mb-[18px]">
        <CardHeader title="This week" />
        <CardBody>
          <div className="scroll-thin grid grid-flow-col auto-cols-[minmax(9rem,1fr)] gap-3 overflow-x-auto">
            {days.map((d) => {
              const items = thisWeek.filter((m) => istDay(m.starts_at) === d).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
              return (
                <div key={d} className={`min-h-36 rounded-xl border p-3 ${d === todayIST() ? "border-accent-200" : "border-slate-200"}`}>
                  <p className="mb-2 text-[13px] text-slate-500">{dayFmt.format(new Date(d + "T00:00:00Z"))}</p>
                  <div className="space-y-2">
                    {items.map((m) => (
                      <a key={m.id} href={m.meet_link ?? "#"} target={m.meet_link ? "_blank" : undefined} rel="noopener noreferrer"
                        className="block rounded-lg bg-accent-50 px-2.5 py-2 text-[13px] text-accent-700 hover:bg-accent-100">
                        <span className="block font-semibold">{hm.format(new Date(m.starts_at))}</span>
                        <span className="block truncate">{m.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </CardBody>
      </Card>

      {canSchedule && (
        <Card className="mb-[18px]">
          <CardHeader title="Schedule a meet" description={conn?.connected ? "Google creates the Meet link and emails the invitations." : undefined} />
          <CardBody>
            {!googleConfigured() ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Google Calendar isn&apos;t set up on the server yet. See SETUP.md, section “Google Calendar”.</p>
            ) : conn?.connected ? (
              <ScheduleMeetingForm departments={invitableDepts} people={pickable} today={todayIST()} />
            ) : (
              <div className="flex flex-wrap items-center gap-4 text-sm text-slate-600">
                <p className="flex-1">Connect your Google Calendar once. Snazzl. then creates each event with a Google Meet link, and Google emails the invitations.</p>
                <LinkButton href="/api/google/connect" prefetch={false} size="lg">Connect Google Calendar</LinkButton>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <div className="grid gap-[18px] lg:grid-cols-2">
        <Card>
          <CardHeader title="Upcoming" />
          {(upcoming as Meeting[] | null)?.length ? <ul className="divide-y divide-slate-100">{(upcoming as Meeting[]).map((m) => row(m, false))}</ul>
            : <EmptyState icon={CalendarDays} compact title="No upcoming meetings" description={canSchedule ? "Schedule one above." : "Invitations will appear here."} />}
        </Card>
        <Card>
          <CardHeader title="Past" />
          {(past as Meeting[] | null)?.length ? <ul className="divide-y divide-slate-100">{(past as Meeting[]).map((m) => row(m, true))}</ul>
            : <p className="px-5 pb-5 text-sm text-slate-500">No past meetings yet.</p>}
        </Card>
      </div>
    </>
  );
}

const shortFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
function formatShort(d: string) {
  return shortFmt.format(new Date(d + "T00:00:00Z"));
}
