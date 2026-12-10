"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { addTaskNote, deleteTask, updateTaskDetails, updateTaskProgress } from "@/app/(app)/tasks/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { TASK_EFFORTS, TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskStatus } from "@/lib/types";
import { DateField } from "@/components/ui/date-field";

export function ProgressForm({ id, progress, status }: { id: string; progress: number; status: TaskStatus }) {
  const [value, setValue] = useState(progress);
  const [st, setSt] = useState<TaskStatus>(status);
  return (
    <ActionForm action={updateTaskProgress} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label={`Progress: ${st === "done" ? 100 : value}%`} htmlFor="pf-progress">
          <input id="pf-progress" name="progress" type="range" min={0} max={100} step={5} value={st === "done" ? 100 : value}
            disabled={st === "done"} onChange={(e) => setValue(Number(e.target.value))} className="mt-2 w-full accent-[#3446C8]" />
          {st === "done" && <input type="hidden" name="progress" value={100} />}
        </Field>
        <Field label="Status" htmlFor="pf-status">
          <Select id="pf-status" name="status" value={st} onChange={(e) => setSt(e.target.value as TaskStatus)}>
            {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={st === "blocked" ? "What is blocking you?" : "Note (optional)"} htmlFor="pf-note">
        <Textarea id="pf-note" name="note" rows={2} required={st === "blocked" && status !== "blocked"}
          placeholder={st === "blocked" ? "Explain so your head can help" : "Add a short update"} />
      </Field>
      <SubmitButton pendingText="Saving…">Update</SubmitButton>
    </ActionForm>
  );
}

export function NoteForm({ taskId }: { taskId: string }) {
  return (
    <ActionForm action={addTaskNote} resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <input type="hidden" name="task_id" value={taskId} />
      <Textarea name="body" rows={1} placeholder="Add a note" required className="flex-1" />
      <SubmitButton variant="secondary" pendingText="Adding…">Add note</SubmitButton>
    </ActionForm>
  );
}

export function EditTaskForm({
  task, isManager, people, projects, usesProjects,
}: { task: Task; isManager: boolean; people: { id: string; name: string }[]; projects: { id: string; name: string }[]; usesProjects: boolean }) {
  return (
    <ActionForm action={updateTaskDetails} className="space-y-3">
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="department_id" value={task.department_id} />
      <Field label="Title" htmlFor="et-title"><Input id="et-title" name="title" defaultValue={task.title} required maxLength={200} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        {usesProjects && (
          isManager ? (
            <Field label="Project" htmlFor="et-project">
              <Select id="et-project" name="project_id" defaultValue={task.project_id ?? ""} required>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          ) : <input type="hidden" name="project_id" value={task.project_id ?? ""} />
        )}
        {isManager ? (
          <Field label="Assignee" htmlFor="et-assignee">
            <Select id="et-assignee" name="assignee_id" defaultValue={task.assignee_id ?? ""}>
              <option value="">Unassigned</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        ) : <input type="hidden" name="assignee_id" value={task.assignee_id ?? ""} />}
        <Field label="Due date" htmlFor="et-due"><DateField id="et-due" name="due_date" value={task.due_date ?? ""} label="Due date" /></Field>
        <Field label="Priority" htmlFor="et-priority">
          <Select id="et-priority" name="priority" defaultValue={task.priority}>
            {TASK_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="Effort" htmlFor="et-effort">
          <Select id="et-effort" name="effort" defaultValue={task.effort}>
            {TASK_EFFORTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Description" htmlFor="et-desc"><Textarea id="et-desc" name="description" defaultValue={task.description} rows={4} /></Field>
      <SubmitButton variant="secondary">Save changes</SubmitButton>
    </ActionForm>
  );
}

export function DeleteTaskButton({ id, redirectTo }: { id: string; redirectTo: string }) {
  const router = useRouter();
  const [state, action] = useActionState(deleteTask, null);
  useEffect(() => { if (state?.ok) router.replace(redirectTo); }, [state, router, redirectTo]);
  return (
    <form action={action} onSubmit={(e) => { if (!confirm("Delete this task? This cannot be undone.")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      {state?.error && <span className="mr-2 text-sm text-red-600">{state.error}</span>}
      <SubmitButton variant="danger" size="sm" pendingText="Deleting…">Delete</SubmitButton>
    </form>
  );
}
