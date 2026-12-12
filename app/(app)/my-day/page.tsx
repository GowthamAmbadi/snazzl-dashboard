import Link from "next/link";
import { CalendarCheck, Sparkles } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import { AnnouncementBanner } from "@/components/announcements/banner";
import { StageBadge } from "@/components/br/badges";
import { MyTargets } from "@/components/targets/my-targets";
import { type Brand } from "@/lib/br";
import { dueLabel, formatDate, formatINR, timeAgo, todayIST } from "@/lib/format";
import { loadLookups } from "@/lib/lookups";
import { isTeamMember } from "@/lib/nav";
import { getTasks, isOverdue } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import type { Notification, Task } from "@/lib/types";
import { displayName, requireViewer } from "@/lib/viewer";
import { PushSettings } from "@/components/push/push-settings";
import { env } from "@/lib/env";

export const metadata = { title: "My day" };

export default async function MyDayPage() {
  const v = await requireViewer();
  const supabase = await createClient();
  const now = new Date();
  const today = todayIST(now);
  const member = isTeamMember(v);
  const myDepts = v.departments.filter((d) => v.memberships.some((m) => m.department_id === d.id));
  const brMember = member && myDepts.some((d) => d.kind === "business_relations");
  const managerScope = v.isSuperAdmin ? v.departments.map((d) => d.id) : v.headOf;

  const [mine, lk, { data: notes }, team, { data: meetings }, brands, { data: claims }] = await Promise.all([
    getTasks(supabase, { assigneeId: v.id, includeDone: true }),
    loadLookups(supabase, v.departments),
    supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(5),
    member ? Promise.resolve([] as Task[]) : getTasks(supabase, {}),
    supabase.from("meetings").select("id, title, starts_at").eq("status", "scheduled")
      .gte("starts_at", now.toISOString()).lte("starts_at", new Date(now.getTime() + 7 * 86_400_000).toISOString()).order("starts_at"),
    brMember ? supabase.from("brands").select("id, name, stage, next_follow_up, lead_name").limit(3000) : Promise.resolve({ data: [] }),
    supabase.from("expenses").select("amount, status").eq("submitted_by", v.id).in("status", ["submitted", "approved"]),
  ]);

  const open = mine.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => isOverdue(t, today));
  const blocked = open.filter((t) => t.status === "blocked");
  const dueNext = [...open].sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999")).slice(0, 6);
  const pendingClaims = (claims ?? []).reduce((s, c) => s + Number(c.amount), 0);
  const myBrands = ((brands.data ?? []) as Pick<Brand, "id" | "name" | "stage" | "next_follow_up" | "lead_name">[]);
  const followUps = myBrands.filter((b) => b.next_follow_up && b.next_follow_up <= today).sort((a, b) => (a.next_follow_up ?? "").localeCompare(b.next_follow_up ?? ""));
  const teamAttention = team.filter((t) => managerScope.includes(t.department_id) && t.assignee_id !== v.id && (t.status === "blocked" || isOverdue(t, today)));
  const deptNames = myDepts.map((d) => d.name).join(", ");

  return (
    <>
      <PageHeader
        title={member ? "My work" : "My day"}
        description={[member ? "Team member view" : null, displayName(v.profile), deptNames || null,
          new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(now)].filter(Boolean).join(" · ")}
        actions={v.isSuperAdmin && !v.setupComplete ? <LinkButton href="/setup">Finish setup</LinkButton>
          : member ? <LinkButton href="/tasks" variant="secondary">Add my task</LinkButton> : undefined} />
      <MyWorkTabs v={v} active="/my-day" />
      <AnnouncementBanner v={v} />
      <PushSettings vapidPublicKey={env.vapidPublicKey} compact />

      <div className="mb-[18px] grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        {brMember ? (
          <>
            <StatCard label="My brands" value={myBrands.length} hint="Brands you own" href="/br/brands" />
            <StatCard label="Follow-ups" value={followUps.length} hint="Due today or earlier" tone={followUps.length ? "danger" : "default"} href="/br/brands?due=1" />
            <StatCard label="Documents to sign" value={myBrands.filter((b) => b.stage === "documents_to_be_signed").length} hint="Brands" />
            <StatCard label="Expenses pending" value={formatINR(pendingClaims)} hint="Awaiting payment" href="/claims" />
          </>
        ) : (
          <>
            <StatCard label="Open tasks" value={open.length} hint="Assigned and self-added" href="/tasks" />
            <StatCard label="Overdue" value={overdue.length} hint={overdue.length ? "Past their due date" : "Nothing late"} tone={overdue.length ? "danger" : "default"} />
            <StatCard label="Blocked" value={blocked.length} hint="Your head is notified" />
            <StatCard label="Meetings" value={meetings?.length ?? 0} hint="Next 7 days" href="/meetings" />
          </>
        )}
      </div>

      {teamAttention.length > 0 && (
        <Card className="mb-[18px]">
          <CardHeader title="Needs your attention" description="Blocked or overdue in your team" />
          <TaskRows tasks={teamAttention.slice(0, 8)} people={lk.peopleName} projects={lk.projectName} today={today} showWho />
        </Card>
      )}

      <div className="mb-[18px] grid gap-[18px] lg:grid-cols-2">
        {brMember && (
          <Card>
            <CardHeader title="Follow-ups due" action={<Link href="/br/brands?due=1" className="text-[13px] text-accent-700 hover:underline">All</Link>} />
            {followUps.length ? (
              <ul className="px-5 pb-3">
                {followUps.slice(0, 6).map((b) => (
                  <li key={b.id} className="border-t border-slate-100 first:border-t-0">
                    <Link href={`/br/brands/${b.id}`} className="flex items-center gap-3 py-3">
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm text-slate-900">{b.name}</span><span className="block text-xs text-slate-500">{b.lead_name || "No contact"}</span></span>
                      <StageBadge stage={b.stage} />
                      <span className="w-16 text-right text-sm font-medium text-red-600">{b.next_follow_up === today ? "Today" : formatDate(b.next_follow_up, { short: true })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={CalendarCheck} compact title="No follow-ups due" />}
          </Card>
        )}
        <Card>
          <CardHeader title="Due next" action={<Link href="/tasks" className="text-[13px] text-accent-700 hover:underline">All tasks</Link>} />
          {dueNext.length ? <TaskRows tasks={dueNext} people={lk.peopleName} projects={lk.projectName} today={today} />
            : <EmptyState icon={CalendarCheck} compact title="Nothing on your plate" description="Tasks assigned to you, or added by you, show up here." />}
        </Card>
        <Card>
          <CardHeader title="Notifications" action={<Link href="/notifications" className="text-[13px] text-accent-700 hover:underline">All</Link>} />
          {(notes as Notification[] | null)?.length ? (
            <ul className="px-5 pb-3">
              {(notes as Notification[]).map((n) => (
                <li key={n.id} className="border-t border-slate-100 first:border-t-0">
                  <Link href={n.link ?? "/notifications"} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0"><span className={`block truncate text-sm ${n.read_at ? "text-slate-600" : "font-medium text-slate-900"}`}>{n.title}</span>
                      {n.body && <span className="block truncate text-xs text-slate-500">{n.body}</span>}</span>
                    <span className="shrink-0 text-xs text-slate-500">{timeAgo(n.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={Sparkles} compact title="No updates yet" />}
        </Card>
      </div>

      <MyTargets supabase={supabase} userId={v.id} />
    </>
  );
}

function TaskRows({ tasks, people, projects, today, showWho }: { tasks: Task[]; people: Record<string, string>; projects: Record<string, string>; today: string; showWho?: boolean }) {
  return (
    <ul className="px-5 pb-3">
      {tasks.map((t) => {
        const due = dueLabel(t.due_date, today);
        const sub = [showWho && t.assignee_id ? people[t.assignee_id] : null, t.project_id ? projects[t.project_id] : null, t.status === "blocked" ? "Blocked" : null].filter(Boolean).join(" · ");
        return (
          <li key={t.id} className="border-t border-slate-100 first:border-t-0">
            <Link href={`/tasks/${t.id}`} className="flex items-start justify-between gap-3 py-3">
              <span className="min-w-0"><span className="block truncate text-sm text-slate-900">{t.title}</span>{sub && <span className="block truncate text-xs text-slate-500">{sub}</span>}</span>
              <span className={`shrink-0 text-sm ${due.tone === "overdue" ? "font-medium text-red-600" : "text-slate-900"}`}>{t.due_date ? formatDate(t.due_date, { short: true }) : "–"}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
