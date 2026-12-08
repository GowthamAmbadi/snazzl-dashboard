import { Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { BrTabs } from "@/components/br/tabs";
import { DecideButtons } from "@/components/money/expense-actions";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { brContext } from "@/lib/br-data";
import { formatDate, formatINR } from "@/lib/format";
import type { Expense } from "@/lib/money";
import { getMembers } from "@/lib/queries";
import { displayName } from "@/lib/viewer";

export const metadata = { title: "BR expenses" };

/** Same records as Settlements (no separate copy), filtered to Business Relations. */
export default async function BrExpensesPage() {
  const { v, dept, supabase, people } = await brContext({ managersOnly: true });
  const [{ data }, members] = await Promise.all([
    supabase.from("expenses").select("*").eq("department_id", dept.id).order("expense_date", { ascending: false }).limit(300),
    getMembers(supabase, dept.id),
  ]);
  const rows = ((data ?? []) as Expense[]).map((e) => ({ ...e, amount: Number(e.amount) }));
  const headIds = new Set(members.filter((m) => m.is_head).map((m) => m.user_id));
  const canDecide = (e: Expense) => e.status === "submitted" && e.submitted_by !== v.id && (v.isSuperAdmin || !headIds.has(e.submitted_by));
  return (
    <>
      <PageHeader title="Business Relations" description="Team expenses: the same records as Settlements. Approve or reject; a head's own expense goes to the Super Admin." />
      <BrTabs active="/br/expenses" manager />
      <Card className="overflow-hidden">
        {rows.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Paid by</th><th className="px-3 py-2 font-medium">Description</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th><th className="px-3 py-2 font-medium">Receipt</th><th className="px-3 py-2 font-medium">Status</th><th className="px-5 py-2 font-medium" />
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {rows.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td className="whitespace-nowrap px-5 py-2.5 text-slate-600">{formatDate(e.expense_date)}</td>
                    <td className="px-3 py-2.5 text-slate-700">{displayName(people.byId.get(e.submitted_by))}</td>
                    <td className="px-3 py-2.5 text-slate-700">{e.payee}{e.note && <span className="block text-xs text-slate-500">{e.note}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums">{formatINR(e.amount)}</td>
                    <td className="px-3 py-2.5">{e.receipt_path ? <a href={`/api/receipts/${e.id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">View</a> : <span className="text-xs text-slate-400">None</span>}</td>
                    <td className="px-3 py-2.5"><ExpenseStatusBadge status={e.status} />{e.status === "rejected" && e.rejection_reason && <span className="block text-xs text-red-700">{e.rejection_reason}</span>}</td>
                    <td className="px-5 py-2.5">{canDecide(e) && <DecideButtons id={e.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Wallet} title="No expenses yet" description="Claims from the Business Relations team appear here." />}
      </Card>
    </>
  );
}
