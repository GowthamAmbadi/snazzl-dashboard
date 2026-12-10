import { redirect } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { DecideButtons } from "@/components/money/expense-actions";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { addDays, formatDate, formatINR, todayIST } from "@/lib/format";
import type { Category, Expense } from "@/lib/money";
import { getMembers, getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Approvals" };

/**
 * Heads approve or reject their team's expense claims here. They see the claims only, never
 * budgets. A head's own claim, and any co-head's, goes to the Super Admin instead.
 */
export default async function ApprovalsPage() {
  const v = await requireViewer();
  if (v.isSuperAdmin) redirect("/budget?view=overall&status=submitted");
  if (!v.headOf.length) redirect("/claims");
  const supabase = await createClient();
  const since = `${addDays(todayIST(), -30)}T00:00:00+05:30`;
  const [{ data: rows }, { data: cats }, people, members] = await Promise.all([
    // The database returns only claims in the departments this person heads (never salaries).
    supabase.from("expenses").select("*").in("department_id", v.headOf).neq("submitted_by", v.id)
      .or(`status.eq.submitted,decided_at.gte.${since}`).order("expense_date", { ascending: false }).limit(300),
    supabase.from("expense_categories").select("id, name"),
    getPeople(supabase), getMembers(supabase),
  ]);
  const all = (rows ?? []) as Expense[];
  const catName = new Map(((cats ?? []) as Pick<Category, "id" | "name">[]).map((c) => [c.id, c.name]));
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const isCoHead = (e: Expense) => members.some((m) => m.user_id === e.submitted_by && m.department_id === e.department_id && m.is_head);
  const waiting = all.filter((e) => e.status === "submitted");
  const decided = all.filter((e) => e.status !== "submitted" && e.approver_id === v.id);

  const row = (e: Expense, actions: boolean) => (
    <li key={e.id} className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-900">{e.payee} <span className="font-normal text-slate-500">· {displayName(people.byId.get(e.submitted_by))}</span></p>
          <p className="text-xs text-slate-500">{formatDate(e.expense_date)} · {catName.get(e.category_id)} · {e.department_id ? deptName.get(e.department_id) : ""}{e.note ? ` · ${e.note}` : ""}</p>
          {e.receipt_path ? <a href={`/api/receipts/${e.id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">Receipt</a>
            : <span className="text-xs text-slate-400">No receipt</span>}
        </div>
        <span className="text-sm font-semibold tabular-nums text-slate-900">{formatINR(e.amount)}</span>
        {actions
          ? (isCoHead(e) ? <span className="text-xs text-slate-400">A head&apos;s claim: the Super Admin decides</span> : <DecideButtons id={e.id} />)
          : <ExpenseStatusBadge status={e.status} />}
      </div>
      {!actions && e.status === "rejected" && e.rejection_reason && <p className="mt-1.5 text-xs text-red-700">Rejected: {e.rejection_reason}</p>}
    </li>
  );

  return (
    <>
      <PageHeader title="Approvals" description="Your team's expense claims. Approve or reject them; a Super Admin then records the payment." />
      <Card className="mb-[18px]">
        <CardHeader title={`Waiting for you (${waiting.length})`} description={waiting.length ? `${formatINR(waiting.reduce((s, e) => s + Number(e.amount), 0))} in total` : undefined} />
        {waiting.length ? <ul className="divide-y divide-slate-100">{waiting.map((e) => row(e, true))}</ul>
          : <EmptyState icon={CircleCheck} compact title="Nothing to approve" description="New claims from your team will appear here." />}
      </Card>
      {decided.length > 0 && (
        <Card>
          <CardHeader title="You decided (last 30 days)" />
          <ul className="divide-y divide-slate-100">{decided.map((e) => row(e, false))}</ul>
        </Card>
      )}
    </>
  );
}
