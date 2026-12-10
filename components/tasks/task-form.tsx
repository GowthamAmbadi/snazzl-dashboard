"use client";
import { useState } from "react";
import { createTask } from "@/app/(app)/tasks/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { TASK_EFFORTS, TASK_PRIORITIES } from "@/lib/types";
import { DateField } from "@/components/ui/date-field";

export interface Option { id: string; name: string }
export interface DeptOption { id: string; name: string; usesProjects: boolean }

/**
 * Assign a task. The assignee list only contains people of the chosen department, and a
 * project is required where the department uses projects (enforced again by the database).
 */
export function TaskForm({
  departments, peopleByDept, projectsByDept, fixedAssignee, defaultProjectId, submitLabel = "Add task",
}: {
  departments: DeptOption[];
  peopleByDept: Record<string, Option[]>;
  projectsByDept: Record<string, Option[]>;
  /** Team members add tasks only for themselves. */
  fixedAssignee?: Option;
  defaultProjectId?: string;
  submitLabel?: string;
}) {
  const [deptId, setDeptId] = useState(departments[0]?.id ?? "");
  const dept = departments.find((d) => d.id === deptId);
  const people = peopleByDept[deptId] ?? [];
  const projects = projectsByDept[deptId] ?? [];
  const noProjects = dept?.usesProjects && projects.length === 0;

  return (
    <ActionForm action={createTask} resetOnSuccess className="space-y-3">
      {departments.length > 1 ? (
        <Field label="Department" htmlFor="tf-dept">
          <Select id="tf-dept" name="department_id" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="department_id" value={deptId} />
      )}
      <Field label="Title" htmlFor="tf-title">
        <Input id="tf-title" name="title" required maxLength={200} placeholder="What needs doing?" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        {dept?.usesProjects && (
          <Field label="Project (required)" htmlFor="tf-project" className="sm:col-span-2">
            {noProjects ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {fixedAssignee ? "You are not on any project yet. Ask your head to add you." : "Create a project first."}
              </p>
            ) : (
              <Select id="tf-project" name="project_id" required defaultValue={defaultProjectId ?? ""}>
                <option value="" disabled>Choose a project</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
        )}
        {fixedAssignee ? (
          <input type="hidden" name="assignee_id" value={fixedAssignee.id} />
        ) : (
          <Field label="Assignee" htmlFor="tf-assignee">
            <Select id="tf-assignee" name="assignee_id" defaultValue="">
              <option value="">Unassigned</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Due date" htmlFor="tf-due">
          <DateField id="tf-due" name="due_date" value="" label="Due date" />
        </Field>
        <Field label="Priority" htmlFor="tf-priority">
          <Select id="tf-priority" name="priority" defaultValue="medium">
            {TASK_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="Effort" htmlFor="tf-effort">
          <Select id="tf-effort" name="effort" defaultValue="M">
            {TASK_EFFORTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Description" htmlFor="tf-desc">
        <Textarea id="tf-desc" name="description" placeholder="Optional details" />
      </Field>
      <SubmitButton pendingText="Adding…">{submitLabel}</SubmitButton>
    </ActionForm>
  );
}
