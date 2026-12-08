"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { invitePeopleBulk, invitePerson } from "@/app/(app)/admin/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";

type Dept = { id: string; name: string };

export function InviteForm({ departments, domain }: { departments: Dept[]; domain: string | null }) {
  return (
    <ActionForm action={invitePerson} resetOnSuccess className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Work email" htmlFor="inv-email">
          <Input id="inv-email" name="email" type="email" required placeholder={domain ? `name@${domain}` : "name@company.com"} />
        </Field>
        <Field label="Name" htmlFor="inv-name"><Input id="inv-name" name="full_name" placeholder="Optional" /></Field>
        <Field label="Department" htmlFor="inv-dept" className="sm:col-span-2">
          <Select id="inv-dept" name="department_id" defaultValue="">
            <option value="">None (e.g. Super Admin only)</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Checkbox name="is_head" label="Department head" />
        <Checkbox name="finance" label="Finance role" />
        <Checkbox name="super_admin" label="Super Admin" />
      </div>
      <SubmitButton pendingText="Inviting…">Invite</SubmitButton>
    </ActionForm>
  );
}

interface Row { key: number; email: string; full_name: string; department_id: string; is_head: boolean; finance: boolean }
const blank = (key: number, department_id = ""): Row => ({ key, email: "", full_name: "", department_id, is_head: false, finance: false });

export function BulkInviteForm({ departments, domain }: { departments: Dept[]; domain: string | null }) {
  const [rows, setRows] = useState<Row[]>(() => [0, 1, 2, 3].map((k) => blank(k)));
  const [next, setNext] = useState(4);
  const update = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const addRow = () => { setRows((r) => [...r, blank(next, r.at(-1)?.department_id)]); setNext((n) => n + 1); };
  const filled = rows.filter((r) => r.email.trim());

  return (
    <ActionForm action={invitePeopleBulk} onSuccess={() => setRows([0, 1, 2, 3].map((k) => blank(k + next)))}>
      <input type="hidden" name="rows" value={JSON.stringify(filled)} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="pb-2 font-medium">Work email</th><th className="pb-2 font-medium">Name</th>
              <th className="pb-2 font-medium">Department</th><th className="pb-2 font-medium">Head</th><th className="pb-2 font-medium">Finance</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-1 pr-2"><Input type="email" value={r.email} aria-label="Email" placeholder={domain ? `name@${domain}` : "email"}
                  onChange={(e) => update(r.key, { email: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRow(); } }} /></td>
                <td className="py-1 pr-2"><Input value={r.full_name} aria-label="Name" onChange={(e) => update(r.key, { full_name: e.target.value })} /></td>
                <td className="py-1 pr-2">
                  <Select value={r.department_id} aria-label="Department" onChange={(e) => update(r.key, { department_id: e.target.value })}>
                    <option value="">None</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </Select>
                </td>
                <td className="py-1 pr-2 text-center"><input type="checkbox" aria-label="Head" checked={r.is_head} onChange={(e) => update(r.key, { is_head: e.target.checked })} className="h-4 w-4 accent-[#3446C8]" /></td>
                <td className="py-1 pr-2 text-center"><input type="checkbox" aria-label="Finance" checked={r.finance} onChange={(e) => update(r.key, { finance: e.target.checked })} className="h-4 w-4 accent-[#3446C8]" /></td>
                <td className="py-1"><button type="button" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))} className="rounded p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Remove row"><Trash2 className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={addRow}><Plus className="h-4 w-4" />Add row</Button>
        <SubmitButton size="sm" pendingText="Inviting…">Invite {filled.length || ""} {filled.length === 1 ? "person" : "people"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
