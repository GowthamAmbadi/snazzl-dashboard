"use client";
import { useState } from "react";
import { submitClaim, updateClaim } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { Expense } from "@/lib/money";
import { DateField } from "@/components/ui/date-field";

type Opt = { id: string; name: string };

export function ClaimForm({
  departments, categories, projectsByDept, today, expense, resubmit,
}: {
  departments: Opt[];
  categories: Opt[];
  projectsByDept: Record<string, Opt[]>;
  today: string;
  expense?: Expense;
  resubmit?: boolean;
}) {
  const [dept, setDept] = useState(expense?.department_id ?? departments[0]?.id ?? "");
  const projects = projectsByDept[dept] ?? [];
  return (
    <ActionForm action={expense ? updateClaim : submitClaim} resetOnSuccess={!expense} className="space-y-3">
      {expense && <input type="hidden" name="id" value={expense.id} />}
      {resubmit && <input type="hidden" name="resubmit" value="true" />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (₹)" htmlFor="cf-amount">
          <Input id="cf-amount" name="amount" inputMode="decimal" required defaultValue={expense?.amount} placeholder="e.g. 1,250" />
        </Field>
        <Field label="Date" htmlFor="cf-date"><DateField id="cf-date" name="expense_date" required value={expense?.expense_date ?? today} today={today} max={today} /></Field>
        <Field label="Category" htmlFor="cf-cat">
          <Select id="cf-cat" name="category_id" required defaultValue={expense?.category_id ?? ""}>
            <option value="" disabled>Choose…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Department" htmlFor="cf-dept">
          <Select id="cf-dept" name="department_id" value={dept} onChange={(e) => setDept(e.target.value)}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        {projects.length > 0 && (
          <Field label="Project (optional)" htmlFor="cf-project" className="sm:col-span-2">
            <Select id="cf-project" name="project_id" defaultValue={expense?.project_id ?? ""}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Paid to" htmlFor="cf-payee" className="sm:col-span-2"><Input id="cf-payee" name="payee" required defaultValue={expense?.payee} placeholder="Vendor or person" /></Field>
      </div>
      <Field label="Note" htmlFor="cf-note"><Textarea id="cf-note" name="note" rows={2} defaultValue={expense?.note} placeholder="What was it for?" /></Field>
      <Field label={expense?.receipt_path ? "Replace receipt (optional)" : "Receipt"} htmlFor="cf-receipt" hint="Photo or PDF, up to 10 MB">
        <input id="cf-receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
          className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-accent-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-accent-700 hover:file:bg-accent-100" />
      </Field>
      <SubmitButton pendingText="Saving…">{expense ? (resubmit ? "Resubmit" : "Save changes") : "Submit claim"}</SubmitButton>
    </ActionForm>
  );
}
