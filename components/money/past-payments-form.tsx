"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { enterPastPayments } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { DateField } from "@/components/ui/date-field";
import { COMPANY_KEY } from "@/lib/money";

type Opt = { id: string; name: string };
interface Row { key: number; expense_date: string; department_id: string; category_id: string; payee: string; amount: string; note: string }

/** Fast entry of past payments from notebooks: recorded directly as Paid. */
export function PastPaymentsForm({ departments, categories, today }: { departments: Opt[]; categories: Opt[]; today: string }) {
  const blank = (key: number, prev?: Row): Row => ({ key, expense_date: prev?.expense_date ?? today, department_id: prev?.department_id ?? "", category_id: prev?.category_id ?? "", payee: "", amount: "", note: "" });
  const [rows, setRows] = useState<Row[]>(() => [blank(0), blank(1), blank(2)]);
  const [next, setNext] = useState(3);
  const update = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const addRow = () => { setRows((r) => [...r, blank(next, r.at(-1))]); setNext((n) => n + 1); };
  const filled = rows.filter((r) => r.amount.trim() || r.payee.trim());
  const total = filled.reduce((s, r) => s + (Number(r.amount.replace(/,/g, "")) || 0), 0);

  return (
    <ActionForm action={enterPastPayments} onSuccess={() => setRows([blank(next + 10), blank(next + 11), blank(next + 12)])}>
      <input type="hidden" name="rows" value={JSON.stringify(filled.map((r) => ({ expense_date: r.expense_date, department_id: r.department_id, category_id: r.category_id, payee: r.payee, amount: r.amount, note: r.note })))} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[880px] text-sm">
          <thead><tr className="text-left text-xs text-slate-500">
            <th className="pb-2 font-medium">Date</th><th className="pb-2 font-medium">Department</th><th className="pb-2 font-medium">Category</th>
            <th className="pb-2 font-medium">Paid to</th><th className="pb-2 font-medium">Amount ₹</th><th className="pb-2 font-medium">Note</th><th />
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="align-top">
                <td className="w-36 py-1 pr-2 align-top"><DateField value={r.expense_date} today={today} onChange={(iso) => update(r.key, { expense_date: iso })} /></td>
                <td className="w-40 py-1 pr-2"><Select value={r.department_id} aria-label="Department" onChange={(e) => update(r.key, { department_id: e.target.value })}><option value="">Choose…</option>{departments.map((d, i) => [<option key={d.id} value={d.id}>{d.name}</option>, i === 0 && d.id === COMPANY_KEY ? <option key="sep" disabled>──────────</option> : null])}</Select></td>
                <td className="w-48 py-1 pr-2"><Select value={r.category_id} aria-label="Category" onChange={(e) => update(r.key, { category_id: e.target.value })}><option value="">Choose…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></td>
                <td className="py-1 pr-2"><Input value={r.payee} aria-label="Paid to" onChange={(e) => update(r.key, { payee: e.target.value })} /></td>
                <td className="w-32 py-1 pr-2"><Input value={r.amount} inputMode="decimal" aria-label="Amount" onChange={(e) => update(r.key, { amount: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRow(); } }} /></td>
                <td className="py-1 pr-2"><Input value={r.note} aria-label="Note" onChange={(e) => update(r.key, { note: e.target.value })} /></td>
                <td className="py-1"><button type="button" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))} className="rounded p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Remove row"><Trash2 className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="ghost" size="sm" onClick={addRow}><Plus className="h-4 w-4" />Add row</Button>
        <SubmitButton size="sm" pendingText="Saving…">Record {filled.length || ""} payment{filled.length === 1 ? "" : "s"}</SubmitButton>
        {filled.length > 0 && <span className="text-sm tabular-nums text-slate-600">Total ₹{total.toLocaleString("en-IN")}</span>}
      </div>
    </ActionForm>
  );
}
