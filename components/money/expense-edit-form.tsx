"use client";
import { useState } from "react";
import { adminDeleteExpense, adminUpdateExpense } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { DateField } from "@/components/ui/date-field";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { COMPANY_KEY, type Expense } from "@/lib/money";

type Opt = { id: string; name: string };

/** Super Admin: correct any field of an expense (paid ones too), or delete it. */
export function ExpenseEditForm({ expense, departments, categories, projectsByDept, today }: {
  expense: Expense; departments: Opt[]; categories: Opt[]; projectsByDept: Record<string, Opt[]>; today: string;
}) {
  const [dept, setDept] = useState(expense.department_id ?? COMPANY_KEY);
  const [date, setDate] = useState(expense.expense_date);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const projects = projectsByDept[dept] ?? [];
  return (
    <div className="space-y-6">
      <ActionForm action={adminUpdateExpense} className="space-y-4">
        <input type="hidden" name="id" value={expense.id} />
        <input type="hidden" name="expense_date" value={date} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date"><DateField value={expense.expense_date} today={today} onChange={setDate} /></Field>
          <Field label="Amount ₹" htmlFor="ee-amount"><Input id="ee-amount" name="amount" inputMode="decimal" required defaultValue={String(expense.amount)} /></Field>
          <Field label="Department" htmlFor="ee-dept">
            <Select id="ee-dept" name="department_id" value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value={COMPANY_KEY}>Company-wide</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label="Category" htmlFor="ee-cat">
            <Select id="ee-cat" name="category_id" defaultValue={expense.category_id} required>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          {projects.length > 0 && (
            <Field label="Project (optional)" htmlFor="ee-proj">
              <Select id="ee-proj" name="project_id" defaultValue={expense.project_id ?? ""}>
                <option value="">None</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Paid to" htmlFor="ee-payee" className={projects.length ? "" : "sm:col-span-2"}><Input id="ee-payee" name="payee" required defaultValue={expense.payee} /></Field>
        </div>
        <Field label="Note" htmlFor="ee-note"><Textarea id="ee-note" name="note" rows={2} defaultValue={expense.note} /></Field>
        <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
      </ActionForm>

      <div className="border-t border-slate-100 pt-4">
        {!confirmDelete ? (
          <button type="button" onClick={() => setConfirmDelete(true)} className="text-[13px] font-medium text-red-600 hover:underline">Delete this expense…</button>
        ) : (
          <ActionForm action={adminDeleteExpense} className="rounded-lg bg-red-50 p-3">
            <input type="hidden" name="id" value={expense.id} />
            <p className="mb-2 text-sm text-red-800">Delete this {expense.status === "paid" ? "paid " : ""}expense of ₹{Number(expense.amount).toLocaleString("en-IN")} ({expense.payee})? It disappears from all totals. The change is recorded in the money log.</p>
            <div className="flex gap-2">
              <SubmitButton variant="danger" size="sm" pendingText="Deleting…">Yes, delete</SubmitButton>
              <button type="button" onClick={() => setConfirmDelete(false)} className="text-[13px] text-slate-600 hover:underline">Cancel</button>
            </div>
          </ActionForm>
        )}
      </div>
    </div>
  );
}
