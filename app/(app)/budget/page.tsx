import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, PiggyBank } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { SlideOver } from "@/components/ui/slide-over";
import { StatCard } from "@/components/ui/stat-card";
import { BudgetGrid, type BudgetLine } from "@/components/money/budget-grid";
import { MonthlyPlannedSpentChart } from "@/components/money/charts";
import { CopyBudgetsButton } from "@/components/money/copy-budgets";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { deptSummary, loadMonth } from "@/lib/budget-data";
import { formatDate, formatINR, todayIST } from "@/lib/format";
import { addMonths, isSpent, monthEnd, monthLabel, monthStart, sumBy, usageLevel, type Category, type Expense } from "@/lib/money";
import { getProjects } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Budget" };

const monthShort = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
const STATUS = {
  none: { tone: "slate" as const, label: "No budget" },
  ok: { tone: "accent" as const, label: "On track" },
  warning: { tone: "orange" as const, label: "Watch" },
  over: { tone: "red" as const, label: "Over budget" },
};

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ month?: string; dept?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  if (!v.isSuperAdmin && !v.isFinance && !isHead(v)) redirect("/my-day");
  const thisMonth = monthStart(todayIST());
  const month = sp.month && /^\d{4}-\d{2}/.test(sp.month) ? monthStart(sp.month) : thisMonth;
  const scope = v.isSuperAdmin || v.isFinance ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const dept = scope.find((d) => d.slug === sp.dept);
  const first = addMonths(month, -5);
  const supabase = await createClient();
  const [{ budgets, expenses }, { data: cats }, projects, { data: trendBudgets }, { data: trendSpend }] = await Promise.all([
    loadMonth(supabase, month),
    supabase.from("expense_categories").select("*"),
    getProjects(supabase),
    supabase.from("budgets").select("department_id, month, amount").is("project_id", null).gte("month", first).lte("month", month),
    supabase.from("expenses").select("department_id, amount, status, expense_date").in("status", ["approved", "paid"]).gte("expense_date", first).lte("expense_date", monthEnd(month)),
  ]);
  const catName = new Map(((cats ?? []) as Category[]).map((c) => [c.id, c.name]));
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries({ month: month === thisMonth ? undefined : month, dept: dept?.slug, ...patch })) if (val) p.set(k, val);
    const s = p.toString();
    return `/budget${s ? `?${s}` : ""}`;
  };

  const rows = scope.map((d) => ({ dept: d, ...deptSummary(d.id, budgets, expenses) }));
  const shown = dept ? rows.filter((r) => r.dept.id === dept.id) : rows;
  const scopeIds = new Set(shown.map((r) => r.dept.id));
  const tot = shown.reduce((a, r) => ({ planned: a.planned + r.planned, spent: a.spent + r.spent, pending: a.pending + r.pending }), { planned: 0, spent: 0, pending: 0 });
  const spentRows = expenses.filter((e) => isSpent(e) && scopeIds.has(e.department_id));
  const byCat = [...sumBy(spentRows, (e) => e.category_id, (e) => e.amount).entries()]
    .map(([id, amount]) => ({ name: catName.get(id) ?? "Other", amount })).sort((a, b) => b.amount - a.amount);
  const catTotal = byCat.reduce((s, c) => s + c.amount, 0);
  const series = Array.from({ length: 6 }, (_, i) => addMonths(first, i)).map((m) => ({
    month: monthShort.format(new Date(m + "T00:00:00Z")),
    planned: (trendBudgets ?? []).filter((b) => b.month === m && scopeIds.has(b.department_id)).reduce((s, b) => s + Number(b.amount), 0),
    spent: ((trendSpend ?? []) as Pick<Expense, "department_id" | "amount" | "expense_date">[])
      .filter((e) => scopeIds.has(e.department_id) && e.expense_date >= m && e.expense_date <= monthEnd(m)).reduce((s, e) => s + Number(e.amount), 0),
  }));
  const deptProjects = dept ? projects.filter((p) => p.department_id === dept.id && p.status !== "archived") : [];

  const lines: BudgetLine[] = v.isSuperAdmin ? v.departments.flatMap((d) => [
    { department_id: d.id, project_id: null, label: d.name, amount: budgets.find((b) => b.department_id === d.id && !b.project_id)?.amount ?? null },
    ...(d.uses_projects ? projects.filter((p) => p.department_id === d.id && p.status === "active").map((p) => ({
      department_id: d.id, project_id: p.id, label: p.name, indent: true, amount: budgets.find((b) => b.project_id === p.id)?.amount ?? null,
    })) : []),
  ]) : [];

  return (
    <>
      <PageHeader title="Budget tracker"
        description={`${monthLabel(first)} to ${monthLabel(month)}${!(v.isSuperAdmin || v.isFinance) ? " · Salaries are not included in your view" : ""}`}
        actions={<>
          {v.isSuperAdmin && (
            <SlideOver label="Set budgets" variant="secondary" size="lg" title={`Budgets for ${monthLabel(month)}`} description="Monthly budget per department and Technology project. Blank means no budget.">
              <div className="mb-4 flex justify-end"><CopyBudgetsButton from={addMonths(month, -1)} to={month} /></div>
              <BudgetGrid key={month} month={month} lines={lines} />
            </SlideOver>
          )}
          <LinkButton href={v.isSuperAdmin || v.isFinance ? "/settlements" : "/claims"} size="lg">Add expense</LinkButton>
        </>} />

      {scope.length > 1 && (
        <PillTabs className="mb-4" active={href({})}
          tabs={[{ href: href({ dept: undefined }), label: "All departments" }, ...scope.map((d) => ({ href: href({ dept: d.slug }), label: d.name }))]} />
      )}
      <div className="mb-5 flex items-center gap-2">
        <Link href={href({ month: addMonths(month, -1) })} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-36 text-center text-sm font-medium">{monthLabel(month)}</span>
        <Link href={href({ month: addMonths(month, 1) })} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
        {month !== thisMonth && <Link href={href({ month: undefined })} className="text-[13px] text-accent-700 hover:underline">This month</Link>}
      </div>

      <div className="mb-[18px] grid grid-cols-1 gap-[18px] sm:grid-cols-3">
        <StatCard label="Planned" value={formatINR(tot.planned)} hint={dept ? dept.name : "All departments"} />
        <StatCard label="Spent" value={formatINR(tot.spent)} hint={tot.planned ? `${Math.round((tot.spent / tot.planned) * 100)}% used · ${formatINR(tot.pending)} awaiting approval` : `${formatINR(tot.pending)} awaiting approval`} />
        <StatCard label="Remaining" value={formatINR(tot.planned - tot.spent)} hint={monthLabel(month)} tone={tot.planned - tot.spent < 0 ? "danger" : "default"} />
      </div>

      <Card className="mb-[18px]">
        <CardHeader title="Department-wise budget" description="Select a department to drill down. Alerts at 80% and 100%." />
        <div className="scroll-thin overflow-x-auto px-5 pb-4">
          <table className="data-table w-full min-w-[640px]">
            <thead><tr><th>Department</th><th>Planned</th><th>Spent</th><th>Remaining</th><th>Used</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map((r) => {
                const st = STATUS[usageLevel(r.spent, r.planned)];
                return (
                  <tr key={r.dept.id}>
                    <td><Link href={href({ dept: r.dept.slug })} className="font-medium text-accent-700 underline decoration-accent-200 underline-offset-4 hover:decoration-accent-600">{r.dept.name}</Link></td>
                    <td className="tabular-nums">{r.planned ? formatINR(r.planned) : <span className="text-slate-400">Not set</span>}</td>
                    <td className="tabular-nums">{formatINR(r.spent)}</td>
                    <td className={`tabular-nums ${r.remaining < 0 ? "font-medium text-red-600" : ""}`}>{r.planned ? formatINR(r.remaining) : "–"}</td>
                    <td className="tabular-nums">{r.planned ? `${Math.round((r.spent / r.planned) * 100)}%` : "–"}</td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mb-[18px] grid gap-[18px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader title={`Monthly planned vs spent: ${dept ? dept.name : "All departments"} (₹ lakh)`} />
          <CardBody>{series.some((r) => r.planned || r.spent) ? <MonthlyPlannedSpentChart rows={series} />
            : <EmptyState icon={PiggyBank} compact title="No budgets or spend yet" description={v.isSuperAdmin ? "Set budgets with the button above." : undefined} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={`Spend by category: ${dept ? dept.name : "All departments"}`} description="Approved + paid, this month" />
          {byCat.length ? (
            <div className="px-5 pb-4">
              <table className="data-table w-full">
                <thead><tr><th>Category</th><th>Spent</th><th>Share</th></tr></thead>
                <tbody>{byCat.map((c) => <tr key={c.name}><td>{c.name}</td><td className="tabular-nums">{formatINR(c.amount)}</td><td className="tabular-nums">{Math.round((c.amount / catTotal) * 100)}%</td></tr>)}</tbody>
              </table>
            </div>
          ) : <p className="px-5 pb-5 text-sm text-slate-500">Nothing spent yet.</p>}
        </Card>
      </div>

      {dept && (
        <div className="grid gap-[18px] lg:grid-cols-2">
          {deptProjects.length > 0 && (
            <Card>
              <CardHeader title="Projects" />
              <div className="px-5 pb-4">
                <table className="data-table w-full">
                  <thead><tr><th>Project</th><th>Planned</th><th>Spent</th><th>Status</th></tr></thead>
                  <tbody>
                    {deptProjects.map((p) => {
                      const planned = Number(budgets.find((b) => b.project_id === p.id)?.amount ?? 0);
                      const spent = expenses.filter((e) => e.project_id === p.id && isSpent(e)).reduce((s, e) => s + e.amount, 0);
                      const st = STATUS[usageLevel(spent, planned)];
                      return <tr key={p.id}><td>{p.name}</td><td className="tabular-nums">{planned ? formatINR(planned) : "–"}</td><td className="tabular-nums">{formatINR(spent)}</td><td><Badge tone={st.tone}>{st.label}</Badge></td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card className={deptProjects.length ? "" : "lg:col-span-2"}>
            <CardHeader title={`${dept.name} spend in ${monthLabel(month)}`} action={<Link href={`/settlements?kind=month&date=${month}&dept=${dept.slug}`} className="text-[13px] text-accent-700 hover:underline">Open in Settlements</Link>} />
            <ul className="px-5 pb-3">
              {expenses.filter((e) => e.department_id === dept.id && e.status !== "rejected").map((e) => (
                <li key={e.id} className="flex items-center gap-3 border-t border-slate-100 py-3 text-sm first:border-t-0">
                  <span className="w-16 text-slate-500">{formatDate(e.expense_date, { short: true })}</span>
                  <span className="flex-1 truncate">{e.payee} <span className="text-slate-500">· {catName.get(e.category_id)}</span></span>
                  <span className="tabular-nums">{formatINR(e.amount)}</span>
                  <ExpenseStatusBadge status={e.status} />
                </li>
              ))}
              {!expenses.some((e) => e.department_id === dept.id) && <li className="py-3 text-sm text-slate-500">No spend recorded.</li>}
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}
