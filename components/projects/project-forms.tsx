"use client";
import { createProject, createProjectsBulk, updateProject } from "@/app/(app)/departments/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { PROJECT_STATUSES, type Project } from "@/lib/types";
import { DateField } from "@/components/ui/date-field";

export function NewProjectForm({ departmentId, people }: { departmentId: string; people: { id: string; name: string }[] }) {
  return (
    <ActionForm action={createProject} resetOnSuccess className="space-y-3">
      <input type="hidden" name="department_id" value={departmentId} />
      <Field label="Name" htmlFor="np-name"><Input id="np-name" name="name" required maxLength={120} placeholder="e.g. Checkout revamp" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start" htmlFor="np-start"><DateField id="np-start" name="start_date" value="" label="Start" /></Field>
        <Field label="Due" htmlFor="np-due"><DateField id="np-due" name="due_date" value="" label="Due" /></Field>
      </div>
      <Field label="Description" htmlFor="np-desc"><Textarea id="np-desc" name="description" rows={2} /></Field>
      {people.length > 0 && (
        <fieldset>
          <legend className="mb-1 text-xs font-medium text-slate-600">Team (people assigned tasks are added automatically)</legend>
          <div className="grid max-h-36 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
            {people.map((p) => <Checkbox key={p.id} name="member_ids" value={p.id} label={p.name} />)}
          </div>
        </fieldset>
      )}
      <SubmitButton pendingText="Creating…">Create project</SubmitButton>
    </ActionForm>
  );
}

export function BulkProjectForm({ departmentId }: { departmentId: string }) {
  return (
    <ActionForm action={createProjectsBulk} resetOnSuccess className="space-y-3">
      <input type="hidden" name="department_id" value={departmentId} />
      <Field label="One project per line" htmlFor="bp-lines" hint="Optional due date after a bar, e.g. Mobile app | 2027-03-31">
        <Textarea id="bp-lines" name="lines" rows={5} placeholder={"Vendor portal\nMobile app | 2027-03-31"} />
      </Field>
      <SubmitButton variant="secondary" pendingText="Creating…">Create projects</SubmitButton>
    </ActionForm>
  );
}

export function EditProjectForm({ project }: { project: Project }) {
  return (
    <ActionForm action={updateProject} className="space-y-3">
      <input type="hidden" name="id" value={project.id} />
      <input type="hidden" name="department_id" value={project.department_id} />
      <Field label="Name" htmlFor="ep-name"><Input id="ep-name" name="name" defaultValue={project.name} required /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start" htmlFor="ep-start"><DateField id="ep-start" name="start_date" value={project.start_date ?? ""} label="Start" /></Field>
        <Field label="Due" htmlFor="ep-due"><DateField id="ep-due" name="due_date" value={project.due_date ?? ""} label="Due" /></Field>
      </div>
      <Field label="Status" htmlFor="ep-status">
        <Select id="ep-status" name="status" defaultValue={project.status}>
          {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </Field>
      <Field label="Description" htmlFor="ep-desc"><Textarea id="ep-desc" name="description" defaultValue={project.description} rows={3} /></Field>
      <SubmitButton variant="secondary">Save project</SubmitButton>
    </ActionForm>
  );
}
