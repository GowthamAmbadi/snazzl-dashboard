import { Receipt } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { SlideOver } from "@/components/ui/slide-over";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import { isTeamMember } from "@/lib/nav";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ClaimForm } from "@/components/money/claim-form";
import { WithdrawButton } from "@/components/money/expense-actions";
import { ExpenseStatusBadge } from "@/components/money/expense-status";
import { formatDate, formatINR, todayIST } from "@/lib/format";
import { COMPANY_LABEL, type Category, type Expense } from "@/lib/money";
import { getProjects } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";

export const metadata = { title: "Claims" };

export default async function ClaimsPage() {
  const v = await requireViewer();
  const supabase = await createClient();
  const [{ data: rows }, { data: cats }, projects] = await Promise.all([
    supabase.from("expenses").select("*").eq("submitted_by", v.id).order("expense_date", { ascending: false }).limit(200),
    supabase.from("expense_categories").select("*").eq("active", true).order("sort_order"),
    getProjects(supabase),
  ]);
  const claims = (rows ?? []) as Expense[];
  // Claims are for your own department(s); Finance and the Super Admin can file for any.
  const depts = (v.isSuperAdmin || v.isFinance ? v.departments : v.departments.filter((d) => v.memberships.some((m) => m.department_id === d.id)))
    .map((d) => ({ id: d.id, name: d.name }));
  const categories = ((cats ?? []) as Category[]).filter((c) => !c.is_salary).map((c) => ({ id: c.id, name: c.name }));
  const projectsByDept: Record<string, { id: string; name: string }[]> = {};
  for (const p of projects.filter((x) => x.status === "active")) (projectsByDept[p.department_id] ??= []).push({ id: p.id, name: p.name });
  const catName = new Map(((cats ?? []) as Category[]).map((c) => [c.id, c.name]));
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const today = todayIST();
  const open = claims.filter((c) => c.status === "submitted" || c.status === "approved");

  return (
    <>
      <PageHeader title={isTeamMember(v) ? "My work" : "My claims"}
        description="Expenses you paid for: Submitted → Approved → Paid. Snazzl. records payments; it doesn't move money."
        actions={depts.length ? (
          <SlideOver label="Submit claim" size="lg" title="Submit a claim" description="Your head approves it; Finance marks it paid.">
            <ClaimForm departments={depts} categories={categories} projectsByDept={projectsByDept} today={today} />
          </SlideOver>
        ) : undefined} />
      <MyWorkTabs v={v} active="/claims" />
      <div>
        <Card className="min-w-0">
          <CardHeader title={`Your claims (${claims.length})`}
            description={open.length ? `${formatINR(open.reduce((s, c) => s + Number(c.amount), 0))} waiting to be paid` : undefined} />
          {claims.length ? (
            <ul className="divide-y divide-slate-100">
              {claims.map((c) => (
                <li key={c.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">{c.payee}</p>
                      <p className="text-xs text-slate-500">{formatDate(c.expense_date)} · {catName.get(c.category_id)} · {c.department_id ? deptName.get(c.department_id) : COMPANY_LABEL}{c.note ? ` · ${c.note}` : ""}</p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-slate-900">{formatINR(c.amount)}</span>
                    <ExpenseStatusBadge status={c.status} />
                    {c.receipt_path ? <a href={`/api/receipts/${c.id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">Receipt</a>
                      : <span className="text-xs text-slate-400">No receipt</span>}
                    {(c.status === "submitted" || c.status === "rejected") && <WithdrawButton id={c.id} />}
                  </div>
                  {c.status === "rejected" && c.rejection_reason && (
                    <p className="mt-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">Rejected: {c.rejection_reason}</p>
                  )}
                  {(c.status === "submitted" || c.status === "rejected") && (
                    <div className="mt-1.5"><SlideOver label={c.status === "rejected" ? "Fix and resubmit" : "Edit"} variant="ghost" size="sm"
                      triggerClassName="text-[13px] font-medium text-accent-700 hover:underline" title={c.status === "rejected" ? "Fix and resubmit" : "Edit claim"}>
                      <ClaimForm expense={c} resubmit={c.status === "rejected"} departments={depts} categories={categories} projectsByDept={projectsByDept} today={today} />
                    </SlideOver></div>
                  )}
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={Receipt} title="No claims yet" description={depts.length ? "Paid for something for work? Submit it with the button above, with a photo of the receipt." : "You're not in a department yet, so you can't file claims."} />}
        </Card>
      </div>
    </>
  );
}
