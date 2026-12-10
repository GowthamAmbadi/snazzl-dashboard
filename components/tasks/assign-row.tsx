"use client";
import { createTask } from "@/app/(app)/tasks/actions";
import { createProject } from "@/app/(app)/departments/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { DateField } from "@/components/ui/date-field";

type Opt = { id: string; name: string };

/** The sample's one-row "Assign a task": project · task · assignee · due · button. */
export function AssignRow({ departmentId, people, projects, usesProjects, defaultProjectId }: {
  departmentId: string; people: Opt[]; projects: Opt[]; usesProjects: boolean; defaultProjectId?: string;
}) {
  return (
    <ActionForm action={createTask} resetOnSuccess
      className={`grid items-end gap-3 ${usesProjects ? "md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_9.5rem_auto]" : "md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_9.5rem_auto]"}`}>
      <input type="hidden" name="department_id" value={departmentId} />
      {usesProjects && (
        <Field label="Project" htmlFor="ar-project">
          <Select id="ar-project" name="project_id" required defaultValue={defaultProjectId ?? projects[0]?.id ?? ""}>
            {!projects.length && <option value="">Create a project first</option>}
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Task" htmlFor="ar-title"><Input id="ar-title" name="title" required maxLength={200} placeholder="What needs doing?" /></Field>
      <Field label="Assign to" htmlFor="ar-assignee">
        <Select id="ar-assignee" name="assignee_id" defaultValue="">
          <option value="">Unassigned</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Field>
      <Field label="Due date" htmlFor="ar-due"><DateField id="ar-due" name="due_date" value="" label="Due date" /></Field>
      <SubmitButton pendingText="Assigning…">Assign task</SubmitButton>
    </ActionForm>
  );
}

/** One-row "New project" (department head and Super Admin). */
export function NewProjectRow({ departmentId }: { departmentId: string }) {
  return (
    <ActionForm action={createProject} resetOnSuccess className="flex flex-col gap-3 sm:flex-row">
      <input type="hidden" name="department_id" value={departmentId} />
      <Input name="name" required maxLength={120} placeholder="Project name" aria-label="Project name" className="flex-1" />
      <SubmitButton pendingText="Creating…">Create project</SubmitButton>
    </ActionForm>
  );
}
