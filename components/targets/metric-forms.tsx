"use client";
import { createMetric, deleteActivity, logActivity, updateMetric } from "@/app/(app)/kpis/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { TARGET_SOURCE_LABEL, type TargetSource } from "@/lib/kpi";
import { X } from "lucide-react";

export function NewMetricForm({ departmentId }: { departmentId: string }) {
  return (
    <ActionForm action={createMetric} resetOnSuccess className="space-y-3">
      <input type="hidden" name="department_id" value={departmentId} />
      <Field label="Target name" htmlFor="nm-label"><Input id="nm-label" name="label" required placeholder="e.g. Demos given" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Counted from" htmlFor="nm-source">
          <Select id="nm-source" name="source" defaultValue="manual">
            {(Object.keys(TARGET_SOURCE_LABEL) as TargetSource[]).map((s) => <option key={s} value={s}>{TARGET_SOURCE_LABEL[s]}</option>)}
          </Select>
        </Field>
        <Field label="Default weekly target" htmlFor="nm-default"><Input id="nm-default" name="default_target" type="number" min={0} defaultValue={5} /></Field>
      </div>
      <SubmitButton size="sm">Add target</SubmitButton>
    </ActionForm>
  );
}

export function EditMetricRow({ metric }: { metric: { id: string; label: string; default_target: number; active: boolean; source: TargetSource } }) {
  return (
    <ActionForm action={updateMetric} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={metric.id} />
      <Field label="Name" htmlFor={`em-${metric.id}`} className="min-w-36 flex-1"><Input id={`em-${metric.id}`} name="label" defaultValue={metric.label} required /></Field>
      <Field label="Default" htmlFor={`emd-${metric.id}`} className="w-20"><Input id={`emd-${metric.id}`} name="default_target" type="number" min={0} defaultValue={metric.default_target} /></Field>
      <Checkbox name="active" defaultChecked={metric.active} label="Active" className="h-9" />
      <SubmitButton size="sm" variant="secondary">Save</SubmitButton>
      <p className="w-full text-xs text-slate-500">{TARGET_SOURCE_LABEL[metric.source]}</p>
    </ActionForm>
  );
}

export function LogActivityForm({ metrics }: { metrics: { id: string; label: string }[] }) {
  return (
    <ActionForm action={logActivity} resetOnSuccess className="flex flex-wrap items-end gap-2">
      <Field label="What" htmlFor="la-metric" className="min-w-40 flex-1">
        <Select id="la-metric" name="metric_id" required>{metrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select>
      </Field>
      <Field label="How many" htmlFor="la-qty" className="w-24"><Input id="la-qty" name="quantity" type="number" min={1} defaultValue={1} /></Field>
      <Field label="Note" htmlFor="la-note" className="min-w-40 flex-1"><Input id="la-note" name="note" placeholder="Optional" /></Field>
      <SubmitButton size="md" variant="secondary">Log</SubmitButton>
    </ActionForm>
  );
}

export function DeleteActivityButton({ id }: { id: string }) {
  return (
    <ActionForm action={deleteActivity}>
      <input type="hidden" name="id" value={id} />
      <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Remove entry"><X className="h-3.5 w-3.5" /></button>
    </ActionForm>
  );
}
