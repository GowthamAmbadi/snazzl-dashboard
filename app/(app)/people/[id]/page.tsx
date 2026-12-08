import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ReviewForm, Stars } from "@/components/people/review-form";
import { formatDate, todayIST } from "@/lib/format";
import { addMonths, monthLabel, monthStart } from "@/lib/money";
import { loadPeopleTasks, statsFor } from "@/lib/people-data";
import { getMembers, getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await requireViewer();
  if (!v.isSuperAdmin && !isHead(v)) redirect("/my-day");
  if (id === v.id) redirect("/people");
  const supabase = await createClient();
  const [people, members] = await Promise.all([getPeople(supabase), getMembers(supabase)]);
  const person = people.byId.get(id);
  const theirDepts = members.filter((m) => m.user_id === id).map((m) => m.department_id);
  if (!person || !(v.isSuperAdmin || theirDepts.some((d) => v.headOf.includes(d)))) notFound();

  const thisMonth = monthStart(todayIST());
  const months = Array.from({ length: 6 }, (_, i) => addMonths(thisMonth, -i));
  const [tasks, { data: reviews }] = await Promise.all([
    loadPeopleTasks(supabase, months[5], addMonths(thisMonth, 1)),
    supabase.from("performance_reviews").select("*").eq("user_id", id).order("period_month", { ascending: false }),
  ]);
  const inMonth = (m: string) => tasks.done.filter((t) => {
    const d = new Date(t.completed_at!).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return d >= m && d < addMonths(m, 1);
  });
  const existing = Object.fromEntries((reviews ?? []).map((r) => [r.period_month as string, { rating: r.rating as number, strengths: r.strengths as string, improvements: r.improvements as string }]));

  return (
    <>
      <PageHeader breadcrumb={<Link href="/people" className="hover:text-slate-800">People</Link>}
        title={<span className="flex items-center gap-3"><Avatar name={displayName(person)} url={person.avatar_url} size="md" />{displayName(person)}</span>}
        description={theirDepts.map((d) => v.departments.find((x) => x.id === d)?.name).filter(Boolean).join(", ")} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card className="overflow-hidden">
            <CardHeader title="Last 6 months" />
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Month</th><th className="px-3 py-2 text-right font-medium">Completed</th><th className="px-3 py-2 text-right font-medium">On time</th>
                <th className="px-3 py-2 text-right font-medium">Effort</th><th className="px-5 py-2 font-medium">Review</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {months.map((m) => {
                  const s = statsFor(id, inMonth(m), []);
                  return (
                    <tr key={m}>
                      <td className="px-5 py-2.5 text-slate-700">{monthLabel(m)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.completed}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.onTimePct === null ? "–" : `${s.onTimePct}%`}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.effort} pts</td>
                      <td className="px-5 py-2.5"><Stars rating={existing[m]?.rating} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="px-5 py-2 text-xs text-slate-400">Open now: {statsFor(id, [], tasks.open).open}, overdue: {statsFor(id, [], tasks.open).overdue}</p>
          </Card>
          <Card>
            <CardHeader title="Reviews" />
            {(reviews ?? []).length ? (
              <ul className="divide-y divide-slate-100">
                {(reviews ?? []).map((r) => (
                  <li key={r.id} className="px-5 py-3 text-sm">
                    <div className="flex items-center gap-3"><span className="font-medium text-slate-900">{monthLabel(r.period_month)}</span><Stars rating={r.rating} />
                      <span className="ml-auto text-xs text-slate-500">by {displayName(people.byId.get(r.reviewer_id))} · {formatDate(r.updated_at.slice(0, 10))}</span></div>
                    {r.strengths && <p className="mt-1 text-slate-700"><span className="text-xs font-medium text-slate-500">Strengths: </span>{r.strengths}</p>}
                    {r.improvements && <p className="mt-1 text-slate-700"><span className="text-xs font-medium text-slate-500">To improve: </span>{r.improvements}</p>}
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 py-4 text-sm text-slate-500">No reviews yet.</p>}
          </Card>
        </div>
        <Card className="h-fit">
          <CardHeader title="Write a review" description="Visible to the Super Admin and this person's head, never to the person." />
          <CardBody><ReviewForm userId={id} months={months.map((m) => ({ value: m, label: monthLabel(m) }))} existing={existing} /></CardBody>
        </Card>
      </div>
    </>
  );
}
