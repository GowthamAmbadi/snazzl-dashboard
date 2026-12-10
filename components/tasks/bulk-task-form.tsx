"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { createTasksBulk } from "@/app/(app)/tasks/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import type { Option } from "./task-form";
import { DateField } from "@/components/ui/date-field";

interface Row { key: number; title: string; assignee_id: string; project_id: string; priority: string; effort: string; due_date: string }
const blank = (key: number, project_id = ""): Row => ({ key, title: "", assignee_id: "", project_id, priority: "medium", effort: "M", due_date: "" });

/** Fast entry: type several tasks in a grid (Tab moves across, Enter adds a row). */
export function BulkTaskForm({
  departmentId, people, projects, usesProjects, defaultProjectId,
}: { departmentId: string; people: Option[]; projects: Option[]; usesProjects: boolean; defaultProjectId?: string }) {
  const [rows, setRows] = useState<Row[]>(() => [0, 1, 2].map((k) => blank(k, defaultProjectId)));
  const [next, setNext] = useState(3);
  const update = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const addRow = () => { setRows((r) => [...r, blank(next, r.at(-1)?.project_id ?? defaultProjectId)]); setNext((n) => n + 1); };
  const filled = rows.filter((r) => r.title.trim());

  return (
    <ActionForm action={createTasksBulk} onSuccess={() => setRows([0, 1, 2].map((k) => blank(k + next, defaultProjectId)))}>
      <input type="hidden" name="department_id" value={departmentId} />
      <input type="hidden" name="rows" value={JSON.stringify(filled)} />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="pb-2 font-medium">Title</th>
              {usesProjects && <th className="pb-2 font-medium">Project</th>}
              <th className="pb-2 font-medium">Assignee</th>
              <th className="pb-2 font-medium">Priority</th>
              <th className="pb-2 font-medium">Effort</th>
              <th className="pb-2 font-medium">Due</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-1 pr-2">
                  <Input value={r.title} placeholder="Task title" aria-label="Title"
                    onChange={(e) => update(r.key, { title: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRow(); } }} />
                </td>
                {usesProjects && (
                  <td className="py-1 pr-2">
                    <Select value={r.project_id} aria-label="Project" onChange={(e) => update(r.key, { project_id: e.target.value })}>
                      <option value="">Choose…</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select>
                  </td>
                )}
                <td className="py-1 pr-2">
                  <Select value={r.assignee_id} aria-label="Assignee" onChange={(e) => update(r.key, { assignee_id: e.target.value })}>
                    <option value="">Unassigned</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </td>
                <td className="w-28 py-1 pr-2">
                  <Select value={r.priority} aria-label="Priority" onChange={(e) => update(r.key, { priority: e.target.value })}>
                    <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
                  </Select>
                </td>
                <td className="w-20 py-1 pr-2">
                  <Select value={r.effort} aria-label="Effort" onChange={(e) => update(r.key, { effort: e.target.value })}>
                    <option>S</option><option>M</option><option>L</option>
                  </Select>
                </td>
                <td className="w-40 py-1 pr-2">
                  <DateField value={r.due_date} label="Due date" onChange={(iso) => update(r.key, { due_date: iso })} />
                </td>
                <td className="py-1">
                  <button type="button" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Remove row">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={addRow}><Plus className="h-4 w-4" />Add row</Button>
        <SubmitButton size="sm" pendingText="Adding…">Add {filled.length || ""} task{filled.length === 1 ? "" : "s"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
