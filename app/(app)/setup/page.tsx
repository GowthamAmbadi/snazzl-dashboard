import Link from "next/link";
import { Check } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { PageHeader } from "@/components/ui/page-header";
import { BulkInviteForm } from "@/components/admin/invite-forms";
import { CompanySettingsForm, DefaultDepartmentsForm, FinishSetupButton, NewDepartmentForm } from "@/components/admin/department-forms";
import { createClient } from "@/lib/supabase/server";
import { requireSuperAdmin } from "@/lib/viewer";
import { BudgetGrid } from "@/components/money/budget-grid";
import { todayIST } from "@/lib/format";
import { monthLabel, monthStart } from "@/lib/money";

export const metadata = { title: "Setup" };

const STEPS = ["Company", "Departments", "Invite people", "Opening budgets"] as const;

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const v = await requireSuperAdmin();
  const step = Math.min(4, Math.max(1, Number((await searchParams).step) || 1));
  const supabase = await createClient();
  const month = monthStart(todayIST());
  const [{ data: settings }, { count: invites }, { data: budgets }] = await Promise.all([
    supabase.from("app_settings").select("*").maybeSingle(),
    supabase.from("invitations").select("id", { count: "exact", head: true }),
    supabase.from("budgets").select("department_id, project_id, amount").eq("month", month),
  ]);
  const doneSteps = [Boolean(settings?.company_domain), v.departments.length > 0, (invites ?? 0) > 1, (budgets ?? []).length > 0];

  return (
    <>
      <PageHeader title="First-time setup" description="A few steps to get your team in. You can change all of this later." />
      <ol className="mb-6 flex flex-wrap gap-2">
        {STEPS.map((label, i) => (
          <li key={label}>
            <Link href={`/setup?step=${i + 1}`} className={cn("flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
              step === i + 1 ? "border-accent-200 bg-accent-50 font-medium text-accent-700" : "border-slate-200 bg-white text-slate-600")}>
              <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-xs",
                doneSteps[i] ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500")}>{doneSteps[i] ? <Check className="h-3 w-3" /> : i + 1}</span>
              {label}
            </Link>
          </li>
        ))}
      </ol>

      <Card>
        {step === 1 && (
          <>
            <CardHeader title="Company" description="Sign-in is restricted to your Google Workspace domain." />
            <CardBody><CompanySettingsForm name={settings?.company_name ?? "Snazzl."} domain={settings?.company_domain ?? null} /></CardBody>
          </>
        )}
        {step === 2 && (
          <>
            <CardHeader title="Departments" description="Technology organises work in projects; the others assign tasks directly." />
            <CardBody>
              {v.departments.length ? (
                <div className="space-y-4">
                  <ul className="flex flex-wrap gap-2">{v.departments.map((d) => <li key={d.id} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm">{d.name}</li>)}</ul>
                  <details><summary className="cursor-pointer text-sm text-accent-700">Add another</summary><div className="mt-3 max-w-md"><NewDepartmentForm /></div></details>
                </div>
              ) : <DefaultDepartmentsForm />}
            </CardBody>
          </>
        )}
        {step === 3 && (
          <>
            <CardHeader title="Invite people" description="Add your team with their department. Tick Head for each department's head. They sign in with Google; no email is sent." />
            <CardBody>
              {v.departments.length ? <BulkInviteForm departments={v.departments.map((d) => ({ id: d.id, name: d.name }))} domain={settings?.company_domain ?? null} />
                : <p className="text-sm text-slate-500">Create departments first.</p>}
            </CardBody>
          </>
        )}
        {step === 4 && (
          <>
            <CardHeader title="Opening budgets" description={`Budgets for ${monthLabel(month)}, per department. Project budgets and later months are set on the Budget page.`} />
            <CardBody>
              {v.departments.length ? (
                <BudgetGrid month={month} lines={v.departments.map((d) => ({
                  department_id: d.id, project_id: null, label: d.name,
                  amount: (budgets ?? []).find((b) => b.department_id === d.id && !b.project_id)?.amount ?? null,
                }))} />
              ) : <p className="text-sm text-slate-500">Create departments first.</p>}
            </CardBody>
          </>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
          {step > 1 ? <Link href={`/setup?step=${step - 1}`} className="text-sm text-slate-600 hover:text-slate-900">Back</Link> : <span />}
          {step < 4 ? <Link href={`/setup?step=${step + 1}`} className="rounded-lg bg-accent-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-accent-700">Next</Link> : <FinishSetupButton />}
        </div>
      </Card>
    </>
  );
}
