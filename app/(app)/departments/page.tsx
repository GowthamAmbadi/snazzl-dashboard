import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { todayIST, weekStart } from "@/lib/format";
import { getMembers, getPeople, getTasks, isOverdue, weightedProgress } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Departments" };

export default async function DepartmentsPage() {
  const v = await requireViewer();
  if (!v.isSuperAdmin) {
    const own = v.departments.find((d) => v.headOf.includes(d.id));
    redirect(own ? `/departments/${own.slug}` : "/tasks");
  }
  const supabase = await createClient();
  const [tasks, members, people] = await Promise.all([getTasks(supabase, { includeDone: true }), getMembers(supabase), getPeople(supabase)]);
  const today = todayIST();
  const monday = weekStart(today);

  return (
    <>
      <PageHeader title="Departments" description="Open a department to assign tasks and manage its work." />
      {!v.departments.length ? (
        <Card><EmptyState icon={LayoutGrid} title="No departments yet" description="Run first-time setup to create them." action={<LinkButton href="/setup">Start setup</LinkButton>} /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <th className="px-5 py-2.5 font-medium">Department</th>
                  <th className="px-3 py-2.5 font-medium">Head</th>
                  <th className="px-3 py-2.5 text-right font-medium">People</th>
                  <th className="px-3 py-2.5 text-right font-medium">Open</th>
                  <th className="px-3 py-2.5 text-right font-medium">Overdue</th>
                  <th className="w-48 px-5 py-2.5 font-medium">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {v.departments.map((d) => {
                  const dt = tasks.filter((t) => t.department_id === d.id);
                  const recent = dt.filter((t) => t.status !== "done" || (t.completed_at ?? "").slice(0, 10) >= monday);
                  const open = dt.filter((t) => t.status !== "done");
                  const overdue = open.filter((t) => isOverdue(t, today)).length;
                  const heads = members.filter((m) => m.department_id === d.id && m.is_head).map((m) => displayName(people.byId.get(m.user_id))).sort();
                  return (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3"><Link href={`/departments/${d.slug}`} className="font-medium text-slate-900 hover:text-accent-700">{d.name}</Link></td>
                      <td className="px-3 py-3 text-slate-600">{heads.length ? heads.join(", ") : <span className="text-slate-400">Not set</span>}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{members.filter((m) => m.department_id === d.id).length}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{open.length}</td>
                      <td className={`px-3 py-3 text-right tabular-nums ${overdue ? "font-medium text-red-600" : "text-slate-400"}`}>{overdue}</td>
                      <td className="px-5 py-3"><ProgressBar value={weightedProgress(recent)} showLabel /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
