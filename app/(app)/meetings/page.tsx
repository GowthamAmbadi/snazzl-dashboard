import { CalendarDays, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CancelMeetingButton, DisconnectGoogleButton } from "@/components/meetings/meeting-buttons";
import { ScheduleMeetingForm } from "@/components/meetings/schedule-form";
import { googleConfigured } from "@/lib/google/calendar";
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
  wrong_account: { tone: "err", text: "Please connect the Google account you sign in to Snazzl with." },
  no_permission: { tone: "err", text: "Snazzl needs permission to manage calendar events. Please allow it when Google asks." },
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
  const deptOf = new Map(members.map((m) => [m.user_id, v.departments.find((d) => d.id === m.department_id)?.name ?? ""]));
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

  return (
    <>
      <PageHeader title="Meetings" description={canSchedule ? "Schedule Google Meet calls. Google sends the invitations." : "Meetings you're invited to. Invitations also arrive in your Google Calendar."} />
      {msg && <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${msg.tone === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <div className={canSchedule ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]" : ""}>
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Upcoming" />
            {(upcoming as Meeting[] | null)?.length ? <ul className="divide-y divide-slate-100">{(upcoming as Meeting[]).map((m) => row(m, false))}</ul>
              : <EmptyState icon={CalendarDays} compact title="No upcoming meetings" description={canSchedule ? "Schedule one on the right." : "Invitations will appear here."} />}
          </Card>
          {(past as Meeting[] | null)?.length ? (
            <Card>
              <CardHeader title="Past" />
              <ul className="divide-y divide-slate-100">{(past as Meeting[]).map((m) => row(m, true))}</ul>
            </Card>
          ) : null}
        </div>

        {canSchedule && (
          <Card className="h-fit">
            <CardHeader title="Schedule a meeting"
              description={conn?.connected ? <span>Sending from <span className="font-medium text-slate-700">{conn.google_email}</span></span> : "Connect your Google Calendar first."}
              action={conn?.connected ? <DisconnectGoogleButton /> : undefined} />
            <CardBody>
              {!googleConfigured() ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Google Calendar isn&apos;t set up on the server yet. See SETUP.md, section “Google Calendar”.</p>
              ) : conn?.connected ? (
                <ScheduleMeetingForm departments={invitableDepts} people={pickable} today={todayIST()} />
              ) : (
                <div className="space-y-3 text-sm text-slate-600">
                  <p>Snazzl creates the event in your calendar with a Google Meet link, and Google emails the invitations. You only connect once.</p>
                  <LinkButton href="/api/google/connect" prefetch={false}>Connect Google Calendar</LinkButton>
                </div>
              )}
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
