"use client";
import { completeSetup, createDepartment, createDepartmentsBulk, removeDepartmentHead, renameDepartment, saveCompanySettings, setDepartmentHead } from "@/app/(app)/admin/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export function CompanySettingsForm({ name, domain }: { name: string; domain: string | null }) {
  return (
    <ActionForm action={saveCompanySettings} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company name" htmlFor="cs-name"><Input id="cs-name" name="company_name" defaultValue={name} /></Field>
        <Field label="Google Workspace domain" htmlFor="cs-domain" hint="Only accounts on this domain can sign in.">
          <Input id="cs-domain" name="company_domain" defaultValue={domain ?? ""} placeholder="snazzl.in" />
        </Field>
      </div>
      <SubmitButton variant="secondary">Save</SubmitButton>
    </ActionForm>
  );
}

export function NewDepartmentForm() {
  return (
    <ActionForm action={createDepartment} resetOnSuccess className="space-y-3">
      <Field label="Name" htmlFor="nd-name"><Input id="nd-name" name="name" required placeholder="e.g. Customer Support" /></Field>
      <div className="flex flex-col gap-2">
        <Checkbox name="uses_projects" label="Organises work in projects (like Technology)" />
        <Checkbox name="business_relations" label="Business Relations workspace" />
      </div>
      <SubmitButton>Add department</SubmitButton>
    </ActionForm>
  );
}

export function DepartmentRowForm({
  dept, people, heads,
}: { dept: { id: string; name: string; uses_projects: boolean }; people: { id: string; name: string }[]; heads: { id: string; name: string }[] }) {
  const candidates = people.filter((p) => !heads.some((h) => h.id === p.id));
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <ActionForm action={renameDepartment} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="id" value={dept.id} />
        <Field label="Name" htmlFor={`dn-${dept.id}`} className="min-w-40 flex-1"><Input id={`dn-${dept.id}`} name="name" defaultValue={dept.name} required /></Field>
        <Checkbox name="uses_projects" defaultChecked={dept.uses_projects} label="Projects" className="h-9" />
        <SubmitButton variant="secondary" size="md">Save</SubmitButton>
      </ActionForm>
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-slate-700">Heads</p>
        {heads.length ? (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {heads.map((h) => (
              <li key={h.id} className="inline-flex items-center gap-1 rounded-full bg-accent-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-accent-700">
                {h.name}
                <ActionForm action={removeDepartmentHead} className="inline-flex">
                  <input type="hidden" name="department_id" value={dept.id} />
                  <input type="hidden" name="user_id" value={h.id} />
                  <button type="submit" className="rounded-full px-1.5 text-accent-700/70 hover:bg-accent-100 hover:text-accent-900" aria-label={`Remove ${h.name} as head`} title="Remove as head">×</button>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : <p className="mb-2 text-xs text-slate-500">No head yet.</p>}
        <ActionForm action={setDepartmentHead} className="flex items-end gap-2">
          <input type="hidden" name="department_id" value={dept.id} />
          <Select name="user_id" defaultValue="" className="flex-1" aria-label={`Add a head to ${dept.name}`}>
            <option value="">Add a head…</option>
            {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <SubmitButton variant="secondary">Add head</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

const DEFAULTS = [
  { name: "Technology", projects: true, br: false },
  { name: "Marketing", projects: false, br: false },
  { name: "Operations", projects: false, br: false },
  { name: "Finance", projects: false, br: false },
  { name: "Business Relations", projects: false, br: true },
];

export function DefaultDepartmentsForm() {
  return (
    <ActionForm action={createDepartmentsBulk} className="space-y-3">
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {DEFAULTS.map((d, i) => (
          <li key={d.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <input type="checkbox" name={`include_${i}`} defaultChecked className="h-4 w-4 accent-[#3446C8]" aria-label={`Create ${d.name}`} />
            <Input name="name" defaultValue={d.name} className="w-56" aria-label="Department name" />
            <Checkbox name={`uses_projects_${i}`} defaultChecked={d.projects} label="Projects" />
            <Checkbox name={`br_${i}`} defaultChecked={d.br} label="Business Relations workspace" />
          </li>
        ))}
      </ul>
      <SubmitButton pendingText="Creating…">Create departments</SubmitButton>
    </ActionForm>
  );
}

export function FinishSetupButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button disabled={pending} onClick={() => start(async () => { await completeSetup(); router.push("/my-day"); })}>
      {pending ? "Finishing…" : "Finish setup"}
    </Button>
  );
}
