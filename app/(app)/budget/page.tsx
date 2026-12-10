import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Lock, PiggyBank, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass, LinkButton } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { SlideOver } from "@/components/ui/slide-over";
import { StatCard } from "@/components/ui/stat-card";
import { BudgetGrid, type BudgetLine } from "@/components/money/budget-grid";
import { MonthlyPlannedSpentChart } from "@/components/money/charts";
import { CopyBudgetsButton } from "@/components/money/copy-budgets";
import { DecideButtons, MarkPaidButton } from "@/components/money/expense-actions";
import { ExpenseEditForm } from "@/components/money/expense-edit-form";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { PastPaymentsForm } from "@/components/money/past-payments-form";
import { CategoryRow, NewCategoryForm } from "@/components/money/settlement-forms";
import { formatDate, formatINR, todayIST } from "@/lib/format";
import { addMonths, COMPANY_KEY, COMPANY_LABEL, isSpent, monthEnd, monthLabel, monthStart, sumBy, usageLevel, type Budget, type Category, type Expense, type Period } from "@/lib/money";
import { getMembers, getPeople, getProjects } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Budget" };

const monthShort = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
const monthShortYear = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const STATUS = {
  none: { tone: "slate" as const, label: "No budget" },
  ok: { tone: "accent" as const, label: "On track" },
  warning: { tone: "orange" as const, label: "Watch" },
  over: { tone: "red" as const, label: "Over budget" },
};
/** The overall chart shows at most this many months (the most recent ones). */
const MAX_TREND_MONTHS = 24;
/** The expense list shows the latest rows; the CSV export has everything. */
const LIST_LIMIT = 300;

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ month?: string; dept?: string; view?: string; status?: string }> }) {
  const sp = await searchParams;
  // Budgets and the money pages are for Super Admins only (database rules agree).
  const v = await requireSuperAdmin();
  const moneyMgr = true;
  const overall = sp.view === "overall";
  const today = todayIST();
  const thisMonth = monthStart(today);
  const month = sp.month && /^\d{4}-\d{2}/.test(sp.month) ? monthStart(sp.month) : thisMonth;
  // The rows of the budget: each department the viewer may see, plus "Company-wide" (costs with
  // no department) for Finance and the Super Admin. `id` is null for Company-wide.
  type Unit = { id: string | null; slug: string; name: string; uses_projects: boolean };
  const scope: Unit[] = [
    ...(moneyMgr ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id)))
      .map((d) => ({ id: d.id, slug: d.slug, name: d.name, uses_projects: d.uses_projects })),
    ...(moneyMgr ? [{ id: null, slug: COMPANY_KEY, name: COMPANY_LABEL, uses_projects: false }] : []),
  ];
  const dept = scope.find((d) => d.slug === sp.dept);
  const status = ["submitted", "approved", "paid", "rejected"].includes(sp.status ?? "") ? sp.status : undefined;

  // Monthly loads the month and the five before it (for the chart); Overall loads everything.
  const supabase = await createClient();
  let bq = supabase.from("budgets").select("*");
  let eq = supabase.from("expenses").select("*").order("expense_date", { ascending: false }).order("created_at", { ascending: false });
  if (!overall) {
    const from = addMonths(month, -5);
    bq = bq.gte("month", from).lte("month", month);
    eq = eq.gte("expense_date", from).lte("expense_date", monthEnd(month));
  }
  const [{ data: budgetRows }, { data: expenseRows }, { data: cats }, projects, people, members, { data: periods }] = await Promise.all([
    bq, eq.limit(10000),
    supabase.from("expense_categories").select("*").order("sort_order"),
    getProjects(supabase), getPeople(supabase), getMembers(supabase),
    supabase.from("settlement_periods").select("*"),
  ]);
  const allBudgets = ((budgetRows ?? []) as Budget[]).map((b) => ({ ...b, amount: Number(b.amount) }));
  const allExpenses = ((expenseRows ?? []) as Expense[]).map((e) => ({ ...e, amount: Number(e.amount) }));
  const categories = (cats ?? []) as Category[];
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const deptName = new Map<string | null, string>([...v.departments.map((d) => [d.id, d.name] as const), [null, COMPANY_LABEL]]);
  const projName = new Map(projects.map((p) => [p.id, p.name]));
  const projectsByDept: Record<string, { id: string; name: string }[]> = {};
  for (const p of projects.filter((x) => x.status !== "archived")) (projectsByDept[p.department_id] ??= []).push({ id: p.id, name: p.name });
  const closedPeriods = (periods ?? []) as Period[];
  const isLocked = (date: string) => closedPeriods.some((p) => p.start_date <= date && p.end_date >= date);

  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const base = { view: overall ? "overall" : undefined, month: overall || month === thisMonth ? undefined : month, dept: dept?.slug, status };
    for (const [k, val] of Object.entries({ ...base, ...patch })) if (val) p.set(k, val);
    const s = p.toString();
    return `/budget${s ? `?${s}` : ""}`;
  };
  const viewTabs = [{ href: href({ view: undefined }), label: "Monthly" }, { href: href({ view: "overall", month: undefined }), label: "Overall" }];

  // Overall counts budgets up to this month: budgets set ahead for future months are not planned yet.
  const inPeriod = overall
    ? { budgets: allBudgets.filter((b) => b.month <= thisMonth), expenses: allExpenses }
    : { budgets: allBudgets.filter((b) => b.month === month), expenses: allExpenses.filter((e) => e.expense_date >= month && e.expense_date <= monthEnd(month)) };

  const summary = (departmentId: string | null) => {
    const planned = inPeriod.budgets.filter((b) => b.department_id === departmentId && !b.project_id).reduce((s, b) => s + b.amount, 0);
    const mine = inPeriod.expenses.filter((e) => e.department_id === departmentId);
    const spent = mine.filter(isSpent).reduce((s, e) => s + e.amount, 0);
    const pending = mine.filter((e) => e.status === "submitted").reduce((s, e) => s + e.amount, 0);
    const toPay = mine.filter((e) => e.status === "approved").reduce((s, e) => s + e.amount, 0);
    return { planned, spent, pending, toPay, remaining: planned - spent };
  };
  const rows = scope.map((d) => ({ dept: d, ...summary(d.id) }));
  const shown = dept ? rows.filter((r) => r.dept.id === dept.id) : rows;
  const scopeIds = new Set<string | null>(shown.map((r) => r.dept.id));
  const tot = shown.reduce((a, r) => ({ planned: a.planned + r.planned, spent: a.spent + r.spent, pending: a.pending + r.pending, toPay: a.toPay + r.toPay }), { planned: 0, spent: 0, pending: 0, toPay: 0 });
  const scoped = inPeriod.expenses.filter((e) => scopeIds.has(e.department_id));
  const byCat = [...sumBy(scoped.filter(isSpent), (e) => e.category_id, (e) => e.amount).entries()]
    .map(([id, amount]) => ({ name: catName.get(id) ?? "Other", amount })).sort((a, b) => b.amount - a.amount);
  const catTotal = byCat.reduce((s, c) => s + c.amount, 0);

  // Chart months: Monthly = the last six; Overall = from the first month with data up to now (max 24).
  const dataMonths = [...allBudgets.filter((b) => b.month <= thisMonth).map((b) => b.month), ...allExpenses.map((e) => monthStart(e.expense_date))].sort();
  const lastData = dataMonths.at(-1);
  const chartLast = overall ? (lastData && lastData > thisMonth ? lastData : thisMonth) : month;
  let chartFirst = overall ? dataMonths[0] ?? thisMonth : addMonths(month, -5);
  if (monthsBetween(chartFirst, chartLast) >= MAX_TREND_MONTHS) chartFirst = addMonths(chartLast, -(MAX_TREND_MONTHS - 1));
  const labelFmt = chartFirst.slice(0, 4) !== chartLast.slice(0, 4) ? monthShortYear : monthShort;
  const series = Array.from({ length: monthsBetween(chartFirst, chartLast) + 1 }, (_, i) => addMonths(chartFirst, i)).map((m) => ({
    month: labelFmt.format(new Date(m + "T00:00:00Z")),
    planned: allBudgets.filter((b) => b.month === m && !b.project_id && scopeIds.has(b.department_id)).reduce((s, b) => s + b.amount, 0),
    spent: allExpenses.filter((e) => isSpent(e) && scopeIds.has(e.department_id) && e.expense_date >= m && e.expense_date <= monthEnd(m)).reduce((s, e) => s + e.amount, 0),
  }));
  const periodLabel = overall ? (dataMonths[0] ? `Since ${monthLabel(dataMonths[0])}` : "All time") : monthLabel(month);

  const deptProjects = dept?.id ? projects.filter((p) => p.department_id === dept.id && p.status !== "archived") : [];
  const monthBudgets = allBudgets.filter((b) => b.month === month);
  const lines: BudgetLine[] = v.isSuperAdmin && !overall ? [
    ...v.departments.flatMap((d): BudgetLine[] => [
      { department_id: d.id, project_id: null, label: d.name, amount: monthBudgets.find((b) => b.department_id === d.id && !b.project_id)?.amount ?? null },
      ...(d.uses_projects ? projects.filter((p) => p.department_id === d.id && p.status === "active").map((p) => ({
        department_id: d.id, project_id: p.id, label: p.name, indent: true, amount: monthBudgets.find((b) => b.project_id === p.id)?.amount ?? null,
      })) : []),
    ]),
    { department_id: null, project_id: null, label: `${COMPANY_LABEL} (rent, bills, no department)`, amount: monthBudgets.find((b) => b.department_id === null && !b.project_id)?.amount ?? null },
  ] : [];

  // The expense list: what the viewer may see in this period, filtered by status.
  const list = scoped.filter((e) => !status || e.status === status);
  const listShown = list.slice(0, LIST_LIMIT);
  // Who may approve: not your own; heads not another head's (incl. their own); Super Admin all.
  const canDecide = (e: Expense) => e.status === "submitted" && e.submitted_by !== v.id && (v.isSuperAdmin ||
    (!!e.department_id && v.headOf.includes(e.department_id) && !members.some((m) => m.user_id === e.submitted_by && m.department_id === e.department_id && m.is_head)));
  const statusTabs = [{ v: undefined, l: "All" }, { v: "submitted", l: "Awaiting approval" }, { v: "approved", l: "Approved, to pay" }, { v: "paid", l: "Paid" }, { v: "rejected", l: "Rejected" }];
  const exportHref = `/api/export/settlements?start=${overall ? "2000-01-01" : month}&end=${overall ? "2100-12-31" : monthEnd(month)}${dept ? `&dept=${dept.id ?? COMPANY_KEY}` : ""}`;

  return (
    <>
      <PageHeader title="Budget tracker"
        description={`${overall ? periodLabel : `${monthLabel(addMonths(month, -5))} to ${monthLabel(month)}`}${!moneyMgr ? " · Salaries are not included in your view" : ""}`}
        actions={<>
          {v.isSuperAdmin && !overall && (
            <SlideOver label="Set budgets" variant="secondary" size="lg" title={`Budgets for ${monthLabel(month)}`} description="Monthly budget per department and Technology project. Blank means no budget.">
              <div className="mb-4 flex justify-end"><CopyBudgetsButton from={addMonths(month, -1)} to={month} /></div>
              <BudgetGrid key={month} month={month} lines={lines} />
            </SlideOver>
          )}
          {moneyMgr && <a href={exportHref} className={buttonClass("secondary", "lg")}><Download className="h-4 w-4" />Export CSV</a>}
          {moneyMgr ? (
            <SlideOver label="Add expense" size="lg" title="Add expenses" description="Payments already made, recorded directly as Paid. Enter adds a row. To claim money back for yourself, use My claims.">
              <PastPaymentsForm departments={[{ id: COMPANY_KEY, name: COMPANY_LABEL }, ...v.departments.map((d) => ({ id: d.id, name: d.name }))]} categories={categories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))} today={today} />
            </SlideOver>
          ) : <LinkButton href="/claims" size="lg">Add expense</LinkButton>}
        </>} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <PillTabs size="sm" className="pb-0" active={overall ? viewTabs[1].href : viewTabs[0].href} tabs={viewTabs} />
        {!overall && (
          <div className="flex items-center gap-2">
            <Link href={href({ month: addMonths(month, -1) })} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
            <span className="min-w-36 text-center text-sm font-medium">{monthLabel(month)}</span>
            <Link href={href({ month: addMonths(month, 1) })} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
            {month !== thisMonth && <Link href={href({ month: undefined })} className="text-[13px] text-accent-700 hover:underline">This month</Link>}
          </div>
        )}
      </div>

      {scope.length > 1 && (
        <PillTabs className="mb-5" active={href({})}
          tabs={[{ href: href({ dept: undefined }), label: "All departments" }, ...scope.map((d) => ({ href: href({ dept: d.slug }), label: d.name }))]} />
      )}

      <div className="mb-[18px] grid grid-cols-1 gap-[18px] sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={overall ? "Planned, all months" : "Planned"} value={formatINR(tot.planned)} hint={`${dept ? dept.name : "All departments"} · ${periodLabel}`} />
        <StatCard label={overall ? "Spent, all time" : "Spent"} value={formatINR(tot.spent)} hint={tot.planned ? `${Math.round((tot.spent / tot.planned) * 100)}% of planned · approved + paid` : "Approved + paid"} />
        <StatCard label="Remaining" value={formatINR(tot.planned - tot.spent)} hint={tot.planned ? periodLabel : "No budget set"} tone={tot.planned - tot.spent < 0 ? "danger" : "default"} />
        <StatCard label="Awaiting approval" value={formatINR(tot.pending)} hint={tot.toPay ? `${formatINR(tot.toPay)} approved, still to pay` : "Nothing approved and unpaid"} href={href({ status: "submitted" })} />
      </div>

      <Card className="mb-[18px]">
        <CardHeader title={overall ? "Department-wise, overall" : "Department-wise budget"} description={overall ? "All budgets up to this month against all approved and paid spend." : "Select a department to drill down. Alerts at 80% and 100%."} />
        <div className="scroll-thin overflow-x-auto px-5 pb-4">
          <table className="data-table w-full min-w-[640px]">
            <thead><tr><th>Department</th><th>Planned</th><th>Spent</th><th>Remaining</th><th>Used</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map((r) => {
                const st = STATUS[usageLevel(r.spent, r.planned)];
                return (
                  <tr key={r.dept.id}>
                    <td><Link href={href({ dept: r.dept.slug })} className="font-medium text-accent-700 underline decoration-accent-200 underline-offset-4 hover:decoration-accent-600">{r.dept.name}</Link>{r.dept.id === null && <span className="block text-xs text-slate-500">Rent, bills, costs with no department</span>}</td>
                    <td className="tabular-nums">{r.planned ? formatINR(r.planned) : <span className="text-slate-400">Not set</span>}</td>
                    <td className="tabular-nums">{formatINR(r.spent)}</td>
                    <td className={`tabular-nums ${r.remaining < 0 ? "font-medium text-red-600" : ""}`}>{r.planned ? formatINR(r.remaining) : "–"}</td>
                    <td className="tabular-nums">{r.planned ? `${Math.round((r.spent / r.planned) * 100)}%` : "–"}</td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                  </tr>
                );
              })}
              {shown.length > 1 && (
                <tr className="font-semibold">
                  <td>Total</td>
                  <td className="tabular-nums">{formatINR(tot.planned)}</td>
                  <td className="tabular-nums">{formatINR(tot.spent)}</td>
                  <td className={`tabular-nums ${tot.planned - tot.spent < 0 ? "text-red-600" : ""}`}>{tot.planned ? formatINR(tot.planned - tot.spent) : "–"}</td>
                  <td className="tabular-nums">{tot.planned ? `${Math.round((tot.spent / tot.planned) * 100)}%` : "–"}</td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mb-[18px] grid gap-[18px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader title={`Monthly planned vs spent: ${dept ? dept.name : "All departments"} (₹ lakh)`} description={overall && series.length > 1 ? `${series[0].month} to ${series.at(-1)!.month}` : undefined} />
          <CardBody>{series.some((r) => r.planned || r.spent) ? <MonthlyPlannedSpentChart rows={series} />
            : <EmptyState icon={PiggyBank} compact title="No budgets or spend yet" description={v.isSuperAdmin ? "Set budgets in the Monthly view." : undefined} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={`Spend by category: ${dept ? dept.name : "All departments"}`} description={`Approved + paid, ${overall ? "all time" : monthLabel(month)}`} />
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

      {dept && deptProjects.length > 0 && !overall && (
        <Card className="mb-[18px]">
          <CardHeader title="Projects" description={monthLabel(month)} />
          <div className="px-5 pb-4">
            <table className="data-table w-full">
              <thead><tr><th>Project</th><th>Planned</th><th>Spent</th><th>Status</th></tr></thead>
              <tbody>
                {deptProjects.map((p) => {
                  const planned = monthBudgets.find((b) => b.project_id === p.id)?.amount ?? 0;
                  const spent = inPeriod.expenses.filter((e) => e.project_id === p.id && isSpent(e)).reduce((s, e) => s + e.amount, 0);
                  const st = STATUS[usageLevel(spent, planned)];
                  return <tr key={p.id}><td>{p.name}</td><td className="tabular-nums">{planned ? formatINR(planned) : "–"}</td><td className="tabular-nums">{formatINR(spent)}</td><td><Badge tone={st.tone}>{st.label}</Badge></td></tr>;
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="min-w-0">
        <CardHeader title={`Expenses: ${dept ? dept.name : "All departments"}, ${overall ? "all time" : monthLabel(month)}`}
          description={`${list.length} record${list.length === 1 ? "" : "s"}${list.length > LIST_LIMIT ? `, latest ${LIST_LIMIT} shown (Export CSV has all)` : ""}`}
          action={moneyMgr ? (
            <SlideOver label="Categories" variant="ghost" size="sm" title="Expense categories" description="Salary categories are visible only to Finance and the Super Admin.">
              <div className="space-y-2">
                {categories.map((c) => <div key={c.id} className="flex items-center gap-2">{c.is_salary && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Restricted" />}<div className="flex-1"><CategoryRow cat={c} /></div></div>)}
                <div className="border-t border-slate-100 pt-3"><NewCategoryForm /></div>
              </div>
            </SlideOver>
          ) : undefined} />
        <PillTabs size="sm" className="mb-2 px-5" active={href({})} tabs={statusTabs.map((t) => ({ href: href({ status: t.v }), label: t.l }))} />
        {listShown.length ? (
          <div className="scroll-thin overflow-x-auto px-5 pb-4">
            <table className="data-table w-full min-w-[920px]">
              <thead><tr><th>Date</th><th>Payee</th><th>Category</th><th>Department</th><th>Submitted by</th><th>Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {listShown.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td className="whitespace-nowrap text-slate-600">{formatDate(e.expense_date, { short: !overall })}</td>
                    <td>
                      <span className="block">{e.payee}</span>
                      {e.note && <span className="block text-xs text-slate-500">{e.note}</span>}
                      {e.receipt_path ? <a href={`/api/receipts/${e.id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">Receipt</a>
                        : !e.historical && <span className="text-xs text-slate-400">No receipt</span>}
                    </td>
                    <td className="text-slate-600">{catName.get(e.category_id)}</td>
                    <td className="text-slate-600">{deptName.get(e.department_id)}{e.project_id ? <span className="block text-xs text-slate-500">{projName.get(e.project_id) ?? "project"}</span> : null}</td>
                    <td className="text-slate-600">{e.historical ? <span className="text-xs">Past payment, entered by {displayName(people.byId.get(e.submitted_by))}</span> : displayName(people.byId.get(e.submitted_by))}</td>
                    <td className="whitespace-nowrap font-medium tabular-nums">{formatINR(e.amount)}</td>
                    <td>
                      <ExpenseStatusBadge status={e.status} />
                      {e.status === "rejected" && e.rejection_reason && <span className="mt-1 block max-w-48 text-xs text-red-700">{e.rejection_reason}</span>}
                      {e.status === "paid" && e.payment_ref && <span className="mt-1 block text-xs text-slate-500">Ref {e.payment_ref}</span>}
                    </td>
                    <td className="text-right">
                      {isLocked(e.expense_date) ? <span className="text-xs text-slate-400">Locked</span> : (
                        <div className="flex flex-col items-end gap-1.5">
                          {canDecide(e) ? <DecideButtons id={e.id} />
                            : e.status === "approved" ? <MarkPaidButton id={e.id} />
                            : e.status === "submitted" ? <span className="text-xs text-slate-400">{e.submitted_by === v.id ? "Yours: another Super Admin decides" : "Waiting for the head"}</span>
                            : null}
                          <SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-accent-700 hover:underline"
                            title="Edit expense" description={e.status === "paid" ? "This payment is already recorded as paid. Correct any mistake here; the change is logged." : "Correct any field, or delete the expense."}>
                            <ExpenseEditForm expense={e} departments={v.departments.map((d) => ({ id: d.id, name: d.name }))}
                              categories={categories.map((c) => ({ id: c.id, name: c.name }))} projectsByDept={projectsByDept} today={today} />
                          </SlideOver>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Wallet} compact title={status ? "Nothing with this status" : `No expenses ${overall ? "yet" : `in ${monthLabel(month)}`}`}
            description={moneyMgr ? "Record payments with Add expense, or wait for claims to come in." : "Claims from your team will appear here."} />}
      </Card>
    </>
  );
}
