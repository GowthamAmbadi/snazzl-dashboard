"use client";
import { useState } from "react";
import { createKpi, recordKpiValue, setKpiActive, updateKpi } from "@/app/(app)/kpis/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SOURCE_HINT, SOURCE_LABEL, type Kpi, type KpiSource } from "@/lib/kpi";

type Opt = { id: string; name: string };

export function KpiForm({
  departments, peopleByDept, kpi,
}: { departments: Opt[]; peopleByDept: Record<string, Opt[]>; kpi?: Kpi }) {
  const [dept, setDept] = useState(kpi?.department_id ?? departments[0]?.id ?? "");
  const [scope, setScope] = useState(kpi?.scope ?? "department");
  const [source, setSource] = useState<KpiSource>(kpi?.source ?? "manual");
  const hint = SOURCE_HINT[source];
  const people = peopleByDept[dept] ?? [];
  // Prefill definitions for automatic KPIs (still editable).
  const [counted, setCounted] = useState(kpi?.what_is_counted ?? "");
  const [formula, setFormula] = useState(kpi?.formula ?? "");
  const [unit, setUnit] = useState(kpi?.unit ?? "");
  function onSource(s: KpiSource) {
    setSource(s);
    const h = SOURCE_HINT[s];
    if (s !== "manual") { setCounted(h.counted); setFormula(h.formula); setUnit(h.unit); }
  }

  return (
    <ActionForm action={kpi ? updateKpi : createKpi} resetOnSuccess={!kpi} className="space-y-3">
      {kpi && <input type="hidden" name="id" value={kpi.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Department" htmlFor="kf-dept">
          <Select id="kf-dept" name="department_id" value={dept} onChange={(e) => setDept(e.target.value)} disabled={!!kpi}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          {kpi && <input type="hidden" name="department_id" value={dept} />}
        </Field>
        <Field label="Measures" htmlFor="kf-scope">
          <Select id="kf-scope" name="scope" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
            <option value="department">The department</option>
            <option value="person">One person</option>
          </Select>
        </Field>
        <Field label={scope === "person" ? "Person" : "Owner (optional)"} htmlFor="kf-owner">
          <Select id="kf-owner" name="owner_id" defaultValue={kpi?.owner_id ?? ""} required={scope === "person"}>
            <option value="">{scope === "person" ? "Choose…" : "No owner"}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Name" htmlFor="kf-name"><Input id="kf-name" name="name" required defaultValue={kpi?.name} placeholder="e.g. Qualified leads" /></Field>
        <Field label="How the actual is found" htmlFor="kf-source" className="sm:col-span-2">
          <Select id="kf-source" name="source" value={source} onChange={(e) => onSource(e.target.value as KpiSource)}>
            {(Object.keys(SOURCE_LABEL) as KpiSource[]).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </Select>
        </Field>
        <Field label="Period" htmlFor="kf-period">
          <Select id="kf-period" name="period" defaultValue={kpi?.period ?? "monthly"}>
            <option value="weekly">Weekly (Mon–Sun)</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option>
          </Select>
        </Field>
        <Field label="Better when" htmlFor="kf-dir">
          <Select id="kf-dir" name="direction" defaultValue={kpi?.direction ?? "higher_better"}>
            <option value="higher_better">Higher</option><option value="lower_better">Lower</option>
          </Select>
        </Field>
        <Field label="Target" htmlFor="kf-target"><Input id="kf-target" name="target" type="number" step="any" required defaultValue={kpi?.target} /></Field>
        <Field label="Unit" htmlFor="kf-unit" hint="e.g. leads, %, ₹, hours"><Input id="kf-unit" name="unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder={hint.unit} /></Field>
      </div>
      <fieldset className="space-y-3 rounded-lg bg-slate-50 p-3">
        <legend className="px-1 text-xs font-semibold text-slate-700">Definition (required, shown next to the KPI)</legend>
        <Field label="What is counted" htmlFor="kf-counted"><Textarea id="kf-counted" name="what_is_counted" rows={2} required value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="e.g. New leads with a phone call completed" /></Field>
        <Field label="Formula" htmlFor="kf-formula"><Textarea id="kf-formula" name="formula" rows={2} required value={formula} onChange={(e) => setFormula(e.target.value)} placeholder="e.g. Count of leads moved to Qualified" /></Field>
        <Field label="Period" htmlFor="kf-perioddef"><Input id="kf-perioddef" name="period_definition" required defaultValue={kpi?.period_definition} placeholder="e.g. Calendar month, IST" /></Field>
      </fieldset>
      <SubmitButton>{kpi ? "Save KPI" : "Add KPI"}</SubmitButton>
    </ActionForm>
  );
}

export function RecordValueForm({ kpiId, periods }: { kpiId: string; periods: { value: string; label: string; current?: number | null }[] }) {
  const [period, setPeriod] = useState(periods.at(-1)?.value ?? "");
  const current = periods.find((p) => p.value === period)?.current;
  return (
    <ActionForm action={recordKpiValue} className="space-y-3">
      <input type="hidden" name="kpi_id" value={kpiId} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Period" htmlFor="rv-period">
          <Select id="rv-period" name="period_start" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {[...periods].reverse().map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="Actual" htmlFor="rv-actual">
          <Input key={period} id="rv-actual" name="actual" type="number" step="any" required defaultValue={current ?? ""} />
        </Field>
      </div>
      <Field label="Note (optional)" htmlFor="rv-note"><Input id="rv-note" name="note" placeholder="Source or context" /></Field>
      <SubmitButton>Save actual</SubmitButton>
    </ActionForm>
  );
}

export function ArchiveKpiButton({ id, active }: { id: string; active: boolean }) {
  return (
    <ActionForm action={setKpiActive}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <SubmitButton variant={active ? "danger" : "secondary"} size="sm">{active ? "Archive KPI" : "Restore KPI"}</SubmitButton>
    </ActionForm>
  );
}
