import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Lock, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { DecideButtons, MarkPaidButton } from "@/components/money/expense-actions";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { PastPaymentsForm } from "@/components/money/past-payments-form";
import { CategoryRow, ClosePeriodButton, NewCategoryForm, ReopenPeriodButton } from "@/components/money/settlement-forms";
import { addDays, formatDate, formatINR, todayIST } from "@/lib/format";
import { isSpent, periodRange, sumBy, type Category, type Expense, type Period } from "@/lib/money";
import { getMembers, getPeople, getProjects } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, isHead, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Settlements" };

const STATUSES = ["submitted", "approved", "paid", "rejected"] as const;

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
  const [{ data: rows }, { data: cats }, { data: periods }, people, members, projects, { data: awaiting }] = await Promise.all([
    q.limit(2000),
    supabase.from("expense_categories").select("*").order("sort_order"),
    supabase.from("settlement_periods").select("*").order("start_date", { ascending: false }).limit(24),
    getPeople(supabase), getMembers(supabase), getProjects(supabase),
    // Everything still waiting, whatever its date, so nothing gets lost between periods.
    supabase.from("expenses").select("id, status, amount").in("status", ["submitted", "approved"]),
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

  return (
    <>
      <PageHeader title="Settlements" description="Every cost, its approval and payment. Snazzl records payments; it doesn't move money."
        actions={moneyMgr ? (
          <a href={`/api/export/settlements?start=${start}&end=${end}${dept ? `&dept=${dept.id}` : ""}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Download className="h-4 w-4" />Export CSV
          </a>) : undefined} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {(["week", "month"] as const).map((k) => (
            <Link key={k} href={href({ kind: k })} className={cn("rounded-md px-3 py-1 text-sm", kind === k ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-500")}>{k === "week" ? "Weekly" : "Monthly"}</Link>
          ))}
        </div>
        <Link href={href({ date: step(-1) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-44 text-center text-sm font-medium text-slate-800">{label}</span>
        <Link href={href({ date: step(1) })} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Next"><ChevronRight className="h-4 w-4" /></Link>
        {closed && <Badge tone="slate"><Lock className="h-3 w-3" />Closed {formatDate(closed.closed_at.slice(0, 10))}</Badge>}
        <div className="ml-auto flex items-center gap-2">
          {v.isFinance && !closed && end < today && <ClosePeriodButton kind={kind} start={start} label={kind === "week" ? "week" : "month"} />}
          {v.isSuperAdmin && closed && <ReopenPeriodButton id={closed.id} />}
        </div>
      </div>

      <form className="mb-5 flex flex-wrap gap-2" action="/settlements">
        <input type="hidden" name="kind" value={kind} /><input type="hidden" name="date" value={anchor} />
        {scope.length > 1 && (
          <select key={dept?.slug ?? "all"} name="dept" defaultValue={dept?.slug ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Department">
            <option value="">All departments</option>{scope.map((d) => <option key={d.id} value={d.slug}>{d.name}</option>)}
          </select>
        )}
        <select key={sp.status ?? "any"} name="status" defaultValue={sp.status ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Status">
          <option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
        <select key={sp.cat ?? "all"} name="cat" defaultValue={sp.cat ?? ""} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm" aria-label="Category">
          <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Filter</button>
      </form>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={`Spent in ${kind === "week" ? "this week" : "this month"}`} value={formatINR(spent.reduce((s, e) => s + e.amount, 0))} hint="Approved + paid" />
        <StatCard label="Paid" value={formatINR(all.filter((e) => e.status === "paid").reduce((s, e) => s + e.amount, 0))} />
        <StatCard label="Waiting for approval" value={waiting.filter((w) => w.status === "submitted").length} hint="All dates" href={href({ status: "submitted" })} />
        <StatCard label="Approved, not paid" value={formatINR(waiting.filter((w) => w.status === "approved").reduce((s, w) => s + Number(w.amount), 0))} hint="All dates" href={href({ status: "approved" })} />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="By department" description="Approved + paid" />
          <Totals rows={[...byDept.entries()].map(([id, amt]) => ({ name: deptName.get(id) ?? "?", amount: amt }))} />
        </Card>
        <Card>
          <CardHeader title="By category" description="Approved + paid" />
          <Totals rows={[...byCat.entries()].map(([id, amt]) => ({ name: catName.get(id) ?? "?", amount: amt }))} />
        </Card>
      </div>

      <Card className="mb-6 min-w-0">
        <CardHeader title={`Records (${list.length})`} description={sp.status || sp.cat ? "Filtered" : undefined} />
        {list.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Paid to</th><th className="px-3 py-2 font-medium">Department · category</th>
                <th className="px-3 py-2 font-medium">Submitted by</th><th className="px-3 py-2 text-right font-medium">Amount</th><th className="px-3 py-2 font-medium">Status</th><th className="px-5 py-2 font-medium">Action</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {list.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td className="whitespace-nowrap px-5 py-2.5 text-slate-600">{formatDate(e.expense_date, { short: true })}</td>
                    <td className="px-3 py-2.5">
                      <p className="text-slate-900">{e.payee}</p>
                      {e.note && <p className="text-xs text-slate-500">{e.note}</p>}
                      {e.receipt_path ? <a href={`/api/receipts/${e.id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">Receipt</a>
                        : !e.historical && <span className="text-xs text-slate-400">No receipt</span>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{deptName.get(e.department_id)}{e.project_id ? ` · ${projName.get(e.project_id) ?? "project"}` : ""}<br /><span className="text-xs text-slate-500">{catName.get(e.category_id)}</span></td>
                    <td className="px-3 py-2.5 text-slate-600">{e.historical ? <span className="text-xs text-slate-500">Past payment, entered by {displayName(people.byId.get(e.submitted_by))}</span> : displayName(people.byId.get(e.submitted_by))}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums text-slate-900">{formatINR(e.amount)}</td>
                    <td className="px-3 py-2.5">
                      <ExpenseStatusBadge status={e.status} />
                      {e.status === "rejected" && e.rejection_reason && <p className="mt-1 max-w-48 text-xs text-red-700">{e.rejection_reason}</p>}
                      {e.status === "paid" && e.payment_ref && <p className="mt-1 text-xs text-slate-500">Ref {e.payment_ref}</p>}
                    </td>
                    <td className="px-5 py-2.5">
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
        ) : <EmptyState icon={Wallet} compact title="No records in this period" description={moneyMgr ? "Enter past payments below, or wait for claims to come in." : "Claims from your team will appear here."} />}
      </Card>

      {moneyMgr && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Disclosure className="h-fit rounded-xl border border-slate-200 bg-white" summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-accent-700" summary="+ Enter past payments (fast entry)">
            <div className="border-t border-slate-100 px-5 py-4">
              <p className="mb-3 text-xs text-slate-500">For payments already made (from notebooks). They are recorded directly as Paid. Enter adds a row.</p>
              <PastPaymentsForm departments={deptOpts} categories={categories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))} today={today} />
            </div>
          </Disclosure>
          <div className="space-y-6">
            <Card>
              <CardHeader title="Categories" description="Salary categories are visible only to Finance and the Super Admin." />
              <CardBody className="space-y-2">
                {categories.map((c) => <div key={c.id} className="flex items-center gap-2">{c.is_salary && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Restricted" />}<div className="flex-1"><CategoryRow cat={c} /></div></div>)}
                <div className="border-t border-slate-100 pt-3"><NewCategoryForm /></div>
              </CardBody>
            </Card>
            {((periods ?? []) as Period[]).length > 0 && (
              <Card>
                <CardHeader title="Closed periods" />
                <ul className="divide-y divide-slate-50">
                  {((periods ?? []) as Period[]).map((p) => (
                    <li key={p.id} className="flex items-center gap-2 px-5 py-2 text-sm">
                      <Lock className="h-3.5 w-3.5 text-slate-400" />
                      <span className="flex-1 text-slate-700">{p.kind === "week" ? "Week" : "Month"} {formatDate(p.start_date, { short: true })} – {formatDate(p.end_date)}</span>
                      {v.isSuperAdmin && <ReopenPeriodButton id={p.id} />}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Totals({ rows }: { rows: { name: string; amount: number }[] }) {
  const sorted = rows.sort((a, b) => b.amount - a.amount);
  const total = sorted.reduce((s, r) => s + r.amount, 0);
  if (!sorted.length) return <p className="px-5 py-4 text-sm text-slate-500">Nothing spent in this period.</p>;
  return (
    <table className="w-full text-sm">
      <tbody className="divide-y divide-slate-50">
        {sorted.map((r) => (
          <tr key={r.name}><td className="px-5 py-2 text-slate-700">{r.name}</td><td className="px-5 py-2 text-right tabular-nums text-slate-900">{formatINR(r.amount)}</td></tr>
        ))}
        <tr className="font-semibold"><td className="px-5 py-2 text-slate-900">Total</td><td className="px-5 py-2 text-right tabular-nums text-slate-900">{formatINR(total)}</td></tr>
      </tbody>
    </table>
  );
}
