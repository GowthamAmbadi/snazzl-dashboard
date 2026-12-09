import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Lock, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { SlideOver } from "@/components/ui/slide-over";
import { StatCard } from "@/components/ui/stat-card";
import { DecideButtons, MarkPaidButton } from "@/components/money/expense-actions";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { PastPaymentsForm } from "@/components/money/past-payments-form";
import { CategoryRow, ClosePeriodButton, NewCategoryForm, ReopenPeriodButton } from "@/components/money/settlement-forms";
import { addDays, formatDate, formatINR, todayIST, weekStart } from "@/lib/format";
import { addMonths, isSpent, monthEnd, monthStart, periodRange, sumBy, type Category, type Expense, type Period } from "@/lib/money";
import { getMembers, getPeople, getProjects } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Settlements" };


export default async function SettlementsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  if (!v.isSuperAdmin && !v.isFinance && !isHead(v)) redirect("/claims");
  const moneyMgr = v.isSuperAdmin || v.isFinance;
  const kind = sp.kind === "week" ? "week" : "month";
  const today = todayIST();
  const anchor = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const { start, end } = periodRange(kind, anchor);
  const scope = moneyMgr ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  const dept = scope.find((d) => d.slug === sp.dept);

  const supabase = await createClient();
  let q = supabase.from("expenses").select("*").gte("expense_date", start).lte("expense_date", end).order("expense_date", { ascending: false });
  if (dept) q = q.eq("department_id", dept.id);
  const [{ data: rows }, { data: cats }, { data: periods }, people, members, projects, { data: awaiting }, { data: recent }] = await Promise.all([
    q.limit(2000),
    supabase.from("expense_categories").select("*").order("sort_order"),
    supabase.from("settlement_periods").select("*").order("start_date", { ascending: false }).limit(24),
    getPeople(supabase), getMembers(supabase), getProjects(supabase),
    // Everything still waiting, whatever its date, so nothing gets lost between periods.
    supabase.from("expenses").select("id, status, amount").in("status", ["submitted", "approved"]),
    supabase.from("expenses").select("amount, status, expense_date, department_id").in("status", ["approved", "paid"])
      .gte("expense_date", addMonths(monthStart(today), -3)).lte("expense_date", today),
  ]);
  const all = ((rows ?? []) as Expense[]).map((e) => ({ ...e, amount: Number(e.amount) }));
  const list = all.filter((e) => (!sp.status || e.status === sp.status) && (!sp.cat || e.category_id === sp.cat));
  const categories = (cats ?? []) as Category[];
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const projName = new Map(projects.map((p) => [p.id, p.name]));
  const spent = all.filter(isSpent);
  const closed = ((periods ?? []) as Period[]).find((p) => p.start_date <= start && p.end_date >= end);
  const waiting = (awaiting ?? []) as { id: string; status: string; amount: number }[];

  const byDept = sumBy(spent, (e) => e.department_id, (e) => e.amount);
  const byCat = sumBy(spent, (e) => e.category_id, (e) => e.amount);
  const label = kind === "week" ? `${formatDate(start, { short: true })} – ${formatDate(end)}` : new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(start + "T00:00:00Z"));
  const step = (n: number) => (kind === "week" ? addDays(start, 7 * n) : (() => { const d = new Date(start + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); })());
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries({ kind, date: anchor, dept: dept?.slug, status: sp.status, cat: sp.cat, ...patch })) if (val) p.set(k, val);
    return `/settlements?${p}`;
  };

  // Who may approve: not your own; heads not for another head's (incl. their own); Super Admin all.
  const canDecide = (e: Expense) => e.status === "submitted" && e.submitted_by !== v.id && (v.isSuperAdmin ||
    (v.headOf.includes(e.department_id) && !members.some((m) => m.user_id === e.submitted_by && m.department_id === e.department_id && m.is_head)));
  const deptOpts = v.departments.map((d) => ({ id: d.id, name: d.name }));

  // History: the last four weeks and three months, with their totals and whether they are closed.
  const hist = ((recent ?? []) as Pick<Expense, "amount" | "expense_date" | "department_id">[]).filter((e) => !dept || e.department_id === dept.id);
  const total = (a: string, b: string) => hist.filter((e) => e.expense_date >= a && e.expense_date <= b).reduce((s2, e) => s2 + Number(e.amount), 0);
  const isClosed = (a: string, b: string) => ((periods ?? []) as Period[]).some((p) => p.start_date <= a && p.end_date >= b);
  const thisMonday = weekStart(today);
  const history = [
    ...[0, 1, 2, 3].map((i) => { const a = addDays(thisMonday, -7 * i); const b = addDays(a, 6); return { key: `w${a}`, label: `${i === 0 ? "This week" : "Week"} (${formatDate(a, { short: true })} to ${formatDate(b, { short: true })})`, a, b, href: href({ kind: "week", date: a }) }; }),
    ...[1, 2, 3].map((i) => { const a = addMonths(monthStart(today), -i); const b = monthEnd(a); return { key: `m${a}`, label: `${new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(a + "T00:00:00Z"))} (month)`, a, b, href: href({ kind: "month", date: a }) }; }),
  ];
  const periodWord = kind === "week" ? "week" : "month";
  const statusTabs = [{ v: undefined, l: "All" }, { v: "submitted", l: "Submitted" }, { v: "approved", l: "Approved" }, { v: "paid", l: "Paid" }, { v: "rejected", l: "Rejected" }];

  return (
    <>
      <PageHeader title="Settlements"
        description={<>{label}{closed ? <> · <Lock className="inline h-3 w-3" /> Closed {formatDate(closed.closed_at.slice(0, 10))}</> : ""} · Snazzl records payments; it doesn&apos;t move money</>}
        actions={<>
          <PillTabs size="sm" className="pb-0" active={href({})} tabs={[{ href: href({ kind: "week" }), label: "Weekly" }, { href: href({ kind: "month" }), label: "Monthly" }]} />
          {moneyMgr && <a href={`/api/export/settlements?start=${start}&end=${end}${dept ? `&dept=${dept.id}` : ""}`} className={buttonClass("secondary", "lg")}><Download className="h-4 w-4" />Export CSV</a>}
          {v.isFinance && !closed && end < today && <ClosePeriodButton kind={kind} start={start} label={periodWord} />}
          {v.isSuperAdmin && closed && <ReopenPeriodButton id={closed.id} />}
        </>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={href({ date: step(-1) })} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-44 text-center text-sm font-medium">{label}</span>
        <Link href={href({ date: step(1) })} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Next"><ChevronRight className="h-4 w-4" /></Link>
        <form className="ml-auto flex flex-wrap gap-2" action="/settlements">
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="date" value={anchor} />
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          {scope.length > 1 && (
            <select key={`dept-${dept?.slug ?? "all"}`} name="dept" defaultValue={dept?.slug ?? ""} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Department">
              <option value="">All departments</option>{scope.map((d) => <option key={d.id} value={d.slug}>{d.name}</option>)}
            </select>
          )}
          <select key={`cat-${sp.cat ?? "all"}`} name="cat" defaultValue={sp.cat ?? ""} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Category">
            <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className={buttonClass("secondary", "md", "h-9")}>Filter</button>
        </form>
      </div>

      <div className="mb-[18px] grid grid-cols-1 gap-[18px] sm:grid-cols-3">
        <StatCard label={`${kind === "week" ? "Week" : "Month"} total`} value={formatINR(spent.reduce((s2, e) => s2 + e.amount, 0))} hint={`${spent.length} entr${spent.length === 1 ? "y" : "ies"} approved or paid`} />
        <StatCard label="Approved, to pay" value={formatINR(waiting.filter((w) => w.status === "approved").reduce((s2, w) => s2 + Number(w.amount), 0))} hint={`${waiting.filter((w) => w.status === "approved").length} entries · all dates`} href={href({ status: "approved" })} />
        <StatCard label="Awaiting approval" value={formatINR(waiting.filter((w) => w.status === "submitted").reduce((s2, w) => s2 + Number(w.amount), 0))} hint={`${waiting.filter((w) => w.status === "submitted").length} entries · all dates`} href={href({ status: "submitted" })} />
      </div>

      <Card className="mb-[18px] min-w-0">
        <CardHeader title={`Expenses this ${periodWord}`} description={`${list.length} record${list.length === 1 ? "" : "s"}`}
          action={moneyMgr ? (
            <div className="flex gap-2">
              <SlideOver label="Categories" variant="ghost" size="sm" title="Expense categories" description="Salary categories are visible only to Finance and the Super Admin.">
                <div className="space-y-2">
                  {categories.map((c) => <div key={c.id} className="flex items-center gap-2">{c.is_salary && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Restricted" />}<div className="flex-1"><CategoryRow cat={c} /></div></div>)}
                  <div className="border-t border-slate-100 pt-3"><NewCategoryForm /></div>
                </div>
              </SlideOver>
              <SlideOver label="Enter past payments" variant="secondary" size="sm" title="Enter past payments" description="Payments already made (from notebooks), recorded directly as Paid. Enter adds a row.">
                <PastPaymentsForm departments={deptOpts} categories={categories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))} today={today} />
              </SlideOver>
            </div>
          ) : undefined} />
        <PillTabs size="sm" className="mb-2 px-5" active={href({})} tabs={statusTabs.map((t) => ({ href: href({ status: t.v }), label: t.l }))} />
        {list.length ? (
          <div className="scroll-thin overflow-x-auto px-5 pb-4">
            <table className="data-table w-full min-w-[920px]">
              <thead><tr><th>Date</th><th>Payee</th><th>Category</th><th>Department</th><th>Submitted by</th><th>Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td className="whitespace-nowrap text-slate-600">{formatDate(e.expense_date, { short: true })}</td>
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
                      {closed ? <span className="text-xs text-slate-400">Locked</span>
                        : canDecide(e) ? <DecideButtons id={e.id} />
                        : e.status === "approved" && v.isFinance ? <MarkPaidButton id={e.id} />
                        : e.status === "submitted" ? <span className="text-xs text-slate-400">{e.submitted_by === v.id ? "Yours: another approver decides" : "Waiting for approver"}</span>
                        : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Wallet} compact title={`No records this ${periodWord}`} description={moneyMgr ? "Enter past payments with the button above, or wait for claims to come in." : "Claims from your team will appear here."} />}
      </Card>

      <div className="mb-[18px] grid gap-[18px] lg:grid-cols-2">
        <Card><CardHeader title="By department" description="Approved + paid" /><Totals rows={[...byDept.entries()].map(([id, amt]) => ({ name: deptName.get(id) ?? "?", amount: amt }))} /></Card>
        <Card><CardHeader title="By category" description="Approved + paid" /><Totals rows={[...byCat.entries()].map(([id, amt]) => ({ name: catName.get(id) ?? "?", amount: amt }))} /></Card>
      </div>

      <Card>
        <CardHeader title="Weekly and monthly history" description="Approved + paid totals" />
        <CardBody>
          <table className="data-table w-full">
            <thead><tr><th>Period</th><th>Total</th><th>Status</th><th /></tr></thead>
            <tbody>
              {history.map((h) => {
                const c = ((periods ?? []) as Period[]).find((p) => p.start_date <= h.a && p.end_date >= h.b);
                return (
                  <tr key={h.key}>
                    <td><Link href={h.href} className="hover:text-accent-700">{h.label}</Link></td>
                    <td className="tabular-nums">{formatINR(total(h.a, h.b))}</td>
                    <td>{isClosed(h.a, h.b) ? <Badge tone="accent"><Lock className="h-3 w-3" />Closed</Badge> : <Badge>Open</Badge>}</td>
                    <td className="text-right">{v.isSuperAdmin && c ? <ReopenPeriodButton id={c.id} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardBody>
      </Card>
    </>
  );
}

function Totals({ rows }: { rows: { name: string; amount: number }[] }) {
  const sorted = rows.sort((a, b) => b.amount - a.amount);
  const total = sorted.reduce((s, r) => s + r.amount, 0);
  if (!sorted.length) return <p className="px-5 pb-5 text-sm text-slate-500">Nothing spent in this period.</p>;
  return (
    <div className="px-5 pb-4">
      <table className="data-table w-full">
        <tbody>
          {sorted.map((r) => <tr key={r.name}><td>{r.name}</td><td className="text-right tabular-nums">{formatINR(r.amount)}</td></tr>)}
          <tr className="font-semibold"><td>Total</td><td className="text-right tabular-nums">{formatINR(total)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}
