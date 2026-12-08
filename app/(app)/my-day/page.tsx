import Link from "next/link";
import { CalendarCheck, Sparkles } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { TaskList } from "@/components/tasks/task-list";
import { MyTargets } from "@/components/targets/my-targets";
import { MyBrDay } from "@/components/br/my-br-day";
import { addDays, timeAgo, todayIST, weekStart } from "@/lib/format";
import { loadLookups } from "@/lib/lookups";
import { getTasks, isOverdue } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import type { Notification } from "@/lib/types";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "My day" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function MyDayPage() {
  const v = await requireViewer();
  const supabase = await createClient();
  const today = todayIST();
  const monday = weekStart(today);
  const sunday = addDays(monday, 6);

  const headDepts = v.departments.filter((d) => v.headOf.includes(d.id));
  const [mine, lk, { data: notes }, teamTasks] = await Promise.all([
    getTasks(supabase, { assigneeId: v.id, includeDone: true }),
    loadLookups(supabase, v.departments),
    supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(6),
    isHead(v) || v.isSuperAdmin ? getTasks(supabase, {}) : Promise.resolve([]),
  ]);

  const open = mine.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => isOverdue(t, today));
  const dueThisWeek = open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= sunday);
  const doneThisWeek = mine.filter((t) => t.status === "done" && (t.completed_at ?? "").slice(0, 10) >= monday);
  const focus = [...overdue, ...dueThisWeek, ...open.filter((t) => t.status === "blocked" && !overdue.includes(t) && !dueThisWeek.includes(t))];
  const focusIds = new Set(focus.map((t) => t.id));
  const rest = open.filter((t) => !focusIds.has(t.id));

  const scopeIds = v.isSuperAdmin ? v.departments.map((d) => d.id) : v.headOf;
  const team = teamTasks.filter((t) => scopeIds.includes(t.department_id) && t.assignee_id !== v.id);
  const teamBlocked = team.filter((t) => t.status === "blocked");
  const teamOverdue = team.filter((t) => isOverdue(t, today));
  const selfAdded = team.filter((t) => t.added_by_self && (t.created_at.slice(0, 10) >= monday));

  return (
    <>
      <PageHeader title={`${greeting()}, ${displayName(v.profile).split(" ")[0]}`}
        description={new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date())}
        actions={v.isSuperAdmin && !v.setupComplete ? <LinkButton href="/setup">Finish setup</LinkButton> : undefined} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Open tasks" value={open.length} href="/tasks" />
        <StatCard label="Overdue" value={overdue.length} tone={overdue.length ? "danger" : "default"} />
        <StatCard label="Due this week" value={dueThisWeek.length} hint="Monday to Sunday" />
        <StatCard label="Done this week" value={doneThisWeek.length} tone="success" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {(teamBlocked.length > 0 || teamOverdue.length > 0) && (
            <Card>
              <CardHeader title="Needs your attention" description={headDepts.length ? headDepts.map((d) => d.name).join(", ") : "All departments"} />
              <TaskList tasks={[...teamBlocked, ...teamOverdue.filter((t) => t.status !== "blocked")]} people={lk.peopleName}
                projects={lk.projectName} departments={lk.deptName} showDepartment={v.isSuperAdmin} viewerId={v.id} />
            </Card>
          )}
          <Card>
            <CardHeader title="Focus" description="Overdue, due this week, and blocked" />
            {focus.length ? <TaskList tasks={focus} people={lk.peopleName} projects={lk.projectName} showAssignee={false} viewerId={v.id} /> : (
              <EmptyState icon={CalendarCheck} title="You're clear for this week" compact
                description={open.length ? "Nothing overdue or due before Sunday." : "No open tasks. Add your own from My tasks."} />
            )}
          </Card>
          {rest.length > 0 && (
            <Card>
              <CardHeader title="Later" />
              <TaskList tasks={rest} people={lk.peopleName} projects={lk.projectName} showAssignee={false} viewerId={v.id} />
            </Card>
          )}
        </div>
        <div className="space-y-6">
          {v.departments.some((d) => d.kind === "business_relations" && v.memberships.some((m) => m.department_id === d.id && !m.is_head)) && <MyBrDay supabase={supabase} userId={v.id} />}
          <MyTargets supabase={supabase} userId={v.id} />
          <Card>
            <CardHeader title="Recent updates" action={<Link href="/notifications" className="text-xs text-accent-700 hover:underline">All</Link>} />
            {(notes as Notification[] | null)?.length ? (
              <ul className="divide-y divide-slate-50">
                {(notes as Notification[]).map((n) => (
                  <li key={n.id}>
                    <Link href={n.link ?? "/notifications"} className="block px-5 py-2.5 hover:bg-slate-50">
                      <p className={`text-sm ${n.read_at ? "text-slate-600" : "font-medium text-slate-900"}`}>{n.title}</p>
                      <p className="text-xs text-slate-400">{timeAgo(n.created_at)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <EmptyState icon={Sparkles} title="No updates yet" compact />}
          </Card>
          {selfAdded.length > 0 && (
            <Card>
              <CardHeader title="Added by team members" description="This week" />
              <TaskList tasks={selfAdded} people={lk.peopleName} viewerId={v.id} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
