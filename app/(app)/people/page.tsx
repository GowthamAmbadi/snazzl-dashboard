import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Stars } from "@/components/people/review-form";
import { todayIST } from "@/lib/format";
import { addMonths, monthLabel, monthStart } from "@/lib/money";
import { loadPeopleTasks, statsFor } from "@/lib/people-data";
import { getMembers, getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "People" };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ month?: string; dept?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  if (!v.isSuperAdmin && !isHead(v)) redirect("/my-day"); // Team Members never see performance data
  const thisMonth = monthStart(todayIST());
  const month = sp.month && /^\d{4}-\d{2}/.test(sp.month) ? monthStart(sp.month) : thisMonth;
  const scope = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const dept = scope.find((d) => d.slug === sp.dept);
  const supabase = await createClient();
  const [people, members, tasks, { data: reviews }] = await Promise.all([
    getPeople(supabase), getMembers(supabase), loadPeopleTasks(supabase, month, addMonths(month, 1)),
    supabase.from("performance_reviews").select("user_id, rating").eq("period_month", month),
  ]);
  const scopeIds = new Set((dept ? [dept] : scope).map((d) => d.id));
  const list = members.filter((m) => scopeIds.has(m.department_id) && m.user_id !== v.id)
    .map((m) => ({ m, p: people.byId.get(m.user_id) }))
    .filter((x): x is { m: typeof x.m; p: NonNullable<typeof x.p> } => !!x.p && x.p.active)
    .sort((a, b) => displayName(a.p).localeCompare(displayName(b.p)));
  const rating = new Map((reviews ?? []).map((r) => [r.user_id, r.rating as number]));
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries({ month, dept: dept?.slug, ...patch })) if (val) p.set(k, val);
    return `/people?${p}`;
  };

  return (
    <>
      <PageHeader title="People" description="Tasks completed, on-time %, effort delivered and your monthly review. Only you and the Super Admin see this; team members don't." />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href={href({ month: addMonths(month, -1) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-36 text-center text-sm font-medium text-slate-800">{monthLabel(month)}</span>
        <Link href={href({ month: addMonths(month, 1) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
        {scope.length > 1 && (
          <form action="/people" className="ml-auto flex gap-2">
            <input type="hidden" name="month" value={month} />
            <select key={dept?.slug ?? "all"} name="dept" defaultValue={dept?.slug ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Department">
              <option value="">All departments</option>{scope.map((d) => <option key={d.id} value={d.slug}>{d.name}</option>)}
            </select>
            <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Show</button>
          </form>
        )}
      </div>
      <Card className="overflow-hidden">
        {list.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2.5 font-medium">Person</th><th className="px-3 py-2.5 text-right font-medium">Completed</th>
                <th className="px-3 py-2.5 text-right font-medium">On time</th><th className="px-3 py-2.5 text-right font-medium">Effort delivered</th>
                <th className="px-3 py-2.5 text-right font-medium">Open</th><th className="px-3 py-2.5 text-right font-medium">Overdue</th><th className="px-5 py-2.5 font-medium">Review</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {list.map(({ m, p }) => {
                  const s = statsFor(p.id, tasks.done, tasks.open);
                  return (
                    <tr key={`${m.department_id}:${p.id}`} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5">
                        <Link href={`/people/${p.id}?month=${month}`} className="flex items-center gap-2">
                          <Avatar name={displayName(p)} url={p.avatar_url} size="xs" />
                          <span><span className="font-medium text-slate-900 hover:text-accent-700">{displayName(p)}</span><span className="block text-xs text-slate-500">{deptName.get(m.department_id)}{m.is_head ? " · Head" : ""}</span></span>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.completed}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.onTimePct === null ? <span className="text-slate-400">–</span> : `${s.onTimePct}%`}<span className="block text-xs text-slate-400">{s.withDue ? `of ${s.withDue} with a due date` : ""}</span></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.effort} pts</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.open}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${s.overdue ? "font-medium text-red-600" : "text-slate-400"}`}>{s.overdue}</td>
                      <td className="px-5 py-2.5"><Stars rating={rating.get(p.id)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="px-5 py-2 text-xs text-slate-400">Effort points: S = 1, M = 2, L = 3. On time = finished on or before the due date (IST).</p>
          </div>
        ) : <EmptyState icon={Users} title="No one to show" description="People in your departments will appear here." />}
      </Card>
    </>
  );
}
