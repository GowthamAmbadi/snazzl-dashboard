"use client";
import { useState } from "react";
import { saveBudgets } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";

export interface BudgetLine { department_id: string | null; project_id: string | null; label: string; indent?: boolean; amount: number | null }

/** Super Admin: monthly budgets per department (and Technology projects). Blank removes. */
export function BudgetGrid({ month, lines }: { month: string; lines: BudgetLine[] }) {
  const k = (l: BudgetLine) => `${l.department_id}:${l.project_id ?? ""}`;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [k(l), l.amount === null ? "" : String(l.amount)])));
  const rows = lines.map((l) => ({ department_id: l.department_id, project_id: l.project_id, amount: values[k(l)] ?? "" }));
  return (
    <ActionForm action={saveBudgets}>
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="rows" value={JSON.stringify(rows)} />
      <ul className="space-y-1.5">
        {lines.map((l) => (
          <li key={k(l)} className="flex items-center gap-3">
            <span className={`flex-1 truncate text-sm ${l.indent ? "pl-4 text-slate-500" : "text-slate-800"}`}>{l.label}</span>
            <span className="text-sm text-slate-400">₹</span>
            <input aria-label={`${l.label} budget`} inputMode="decimal" value={values[k(l)]} placeholder="–"
              onChange={(e) => setValues((v) => ({ ...v, [k(l)]: e.target.value.replace(/[^0-9.,]/g, "") }))}
              className="h-8 w-32 rounded-md border border-slate-200 px-2 text-right text-sm tabular-nums focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-100" />
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center gap-3">
        <SubmitButton size="sm">Save budgets</SubmitButton>
        <span className="text-xs text-slate-500">Leave blank for no budget.</span>
      </div>
    </ActionForm>
  );
}
