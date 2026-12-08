import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, PiggyBank } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { BudgetGrid, type BudgetLine } from "@/components/money/budget-grid";
import { BudgetMeter } from "@/components/money/budget-meter";
import { CategoryChart, PlannedSpentChart } from "@/components/money/charts";
import { CopyBudgetsButton } from "@/components/money/copy-budgets";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { deptSummary, loadMonth } from "@/lib/budget-data";
import { formatDate, formatINR, todayIST } from "@/lib/format";
import { addMonths, isSpent, monthLabel, monthStart, sumBy, type Category } from "@/lib/money";
import { getProjects } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Budget" };

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ month?: string; dept?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  if (!v.isSuperAdmin && !v.isFinance && !isHead(v)) redirect("/my-day");
  const thisMonth = monthStart(todayIST());
  const month = sp.month && /^\d{4}-\d{2}/.test(sp.month) ? monthStart(sp.month) : thisMonth;
  const scope = v.isSuperAdmin || v.isFinance ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const dept = scope.find((d) => d.slug === sp.dept);
  const supabase = await createClient();
  const [{ budgets, expenses }, { data: cats }, projects] = await Promise.all([
    loadMonth(supabase, month), supabase.from("expense_categories").select("*"), getProjects(supabase),
  ]);
  const catName = new Map(((cats ?? []) as Category[]).map((c) => [c.id, c.name]));
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries({ month, dept: dept?.slug, ...patch })) if (val) p.set(k, val);
    return `/budget?${p}`;
  };

  const rows = scope.map((d) => ({ dept: d, ...deptSummary(d.id, budgets, expenses) }));
  const shown = dept ? rows.filter((r) => r.dept.id === dept.id) : rows;
  const tot = shown.reduce((a, r) => ({ planned: a.planned + r.planned, spent: a.spent + r.spent, pending: a.pending + r.pending }), { planned: 0, spent: 0, pending: 0 });
  const scopeIds = new Set(shown.map((r) => r.dept.id));
  const spentRows = expenses.filter((e) => isSpent(e) && scopeIds.has(e.department_id));
  const byCat = [...sumBy(spentRows, (e) => e.category_id, (e) => e.amount).entries()]
    .map(([id, amount]) => ({ name: catName.get(id) ?? "Other", amount })).sort((a, b) => b.amount - a.amount);
  const deptProjects = dept ? projects.filter((p) => p.department_id === dept.id && p.status !== "archived") : [];

  // Budget editor lines (Super Admin): each department, then its projects.
  const lines: BudgetLine[] = v.isSuperAdmin ? v.departments.flatMap((d) => [
    { department_id: d.id, project_id: null, label: d.name, amount: budgets.find((b) => b.department_id === d.id && !b.project_id)?.amount ?? null },
    ...(d.uses_projects ? projects.filter((p) => p.department_id === d.id && p.status === "active").map((p) => ({
      department_id: d.id, project_id: p.id, label: p.name, indent: true, amount: budgets.find((b) => b.project_id === p.id)?.amount ?? null,
    })) : []),
  ]) : [];

  return (
    <>
      <PageHeader title="Budget" breadcrumb={dept ? <Link href={href({ dept: undefined })} className="hover:text-slate-800">All departments</Link> : undefined}
        description={`${dept ? dept.name + " · " : ""}Monthly budgets vs approved and paid spend. Alerts at 80% and 100%.${!(v.isSuperAdmin || v.isFinance) ? " Salaries are not included in your view." : ""}`} />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href={href({ month: addMonths(month, -1) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-36 text-center text-sm font-medium text-slate-800">{monthLabel(month)}</span>
        <Link href={href({ month: addMonths(month, 1) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
        {month !== thisMonth && <Link href={href({ month: thisMonth })} className="text-xs text-accent-700 hover:underline">This month</Link>}
        {scope.length > 1 && (
          <form action="/budget" className="ml-auto flex gap-2">
            <input type="hidden" name="month" value={month} />
            <select key={dept?.slug ?? "all"} name="dept" defaultValue={dept?.slug ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Department">
              <option value="">All departments</option>{scope.map((d) => <option key={d.id} value={d.slug}>{d.name}</option>)}
            </select>
            <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Show</button>
          </form>
        )}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Planned" value={formatINR(tot.planned)} />
        <StatCard label="Spent" value={formatINR(tot.spent)} hint="Approved + paid" />
        <StatCard label="Remaining" value={formatINR(tot.planned - tot.spent)} tone={tot.planned - tot.spent < 0 ? "danger" : "default"} />
        <StatCard label="Awaiting approval" value={formatINR(tot.pending)} />
      </div>

      <div className="mb-6">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader title="Department-wise" description="Select a department to drill down" />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Department</th><th className="px-3 py-2 text-right font-medium">Planned</th><th className="px-3 py-2 text-right font-medium">Spent</th>
                <th className="px-3 py-2 text-right font-medium">Remaining</th><th className="w-64 px-5 py-2 font-medium">Used</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {shown.map((r) => (
                  <tr key={r.dept.id} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5"><Link href={href({ dept: r.dept.slug })} className="font-medium text-slate-900 hover:text-accent-700">{r.dept.name}</Link></td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.planned ? formatINR(r.planned) : <span className="text-slate-400">Not set</span>}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(r.spent)}</td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${r.remaining < 0 ? "font-medium text-red-600" : ""}`}>{r.planned ? formatINR(r.remaining) : "–"}</td>
                    <td className="px-5 py-2.5"><BudgetMeter spent={r.spent} planned={r.planned} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Planned vs spent" description={monthLabel(month)} />
          <CardBody>
            {shown.some((r) => r.planned || r.spent) ? <PlannedSpentChart rows={shown.map((r) => ({ name: r.dept.name, planned: r.planned, spent: r.spent }))} />
              : <EmptyState icon={PiggyBank} compact title="No budgets or spend this month" description={v.isSuperAdmin ? "Set budgets below." : undefined} />}
          </CardBody>
        </Card>
        <Card className="min-w-0">
          <CardHeader title="Spend by category" description="Approved + paid" />
          <CardBody>{byCat.length ? <CategoryChart rows={byCat} /> : <p className="text-sm text-slate-500">Nothing spent yet.</p>}</CardBody>
        </Card>
        {dept && deptProjects.length > 0 && (
          <Card className="min-w-0">
            <CardHeader title="Projects" />
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-50">
                {deptProjects.map((p) => {
                  const planned = budgets.find((b) => b.project_id === p.id)?.amount ?? 0;
                  const spent = expenses.filter((e) => e.project_id === p.id && isSpent(e)).reduce((s, e) => s + e.amount, 0);
                  return (
                    <tr key={p.id}>
                      <td className="px-5 py-2.5 text-slate-800">{p.name}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{formatINR(spent)} / {planned ? formatINR(planned) : "–"}</td>
                      <td className="w-36 px-5 py-2.5"><BudgetMeter spent={spent} planned={Number(planned)} compact /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      {dept && (
        <Card className="mb-6">
          <CardHeader title={`${dept.name} spend in ${monthLabel(month)}`} action={<Link href={`/settlements?kind=month&date=${month}&dept=${dept.slug}`} className="text-xs text-accent-700 hover:underline">Open in Settlements</Link>} />
          <ul className="divide-y divide-slate-50">
            {expenses.filter((e) => e.department_id === dept.id && e.status !== "rejected").map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="w-16 text-slate-500">{formatDate(e.expense_date, { short: true })}</span>
                <span className="flex-1 truncate text-slate-800">{e.payee} <span className="text-slate-500">· {catName.get(e.category_id)}</span></span>
                <span className="tabular-nums">{formatINR(e.amount)}</span>
                <ExpenseStatusBadge status={e.status} />
              </li>
            ))}
            {!expenses.some((e) => e.department_id === dept.id) && <li className="px-5 py-3 text-sm text-slate-500">No spend recorded.</li>}
          </ul>
        </Card>
      )}

      {v.isSuperAdmin && (
        <Disclosure className="rounded-xl border border-slate-200 bg-white" defaultOpen={!budgets.length}
          summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-accent-700" summary={`Set budgets for ${monthLabel(month)}`}>
          <div className="border-t border-slate-100 px-5 py-4">
            <div className="mb-3 flex justify-end"><CopyBudgetsButton from={addMonths(month, -1)} to={month} /></div>
            <BudgetGrid key={month} month={month} lines={lines} />
          </div>
        </Disclosure>
      )}
    </>
  );
}
