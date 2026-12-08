"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { setTaskStatus } from "@/app/(app)/tasks/actions";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { TASK_STATUSES, type Task, type TaskStatus } from "@/lib/types";
import { DueText, EffortChip, PriorityBadge } from "./badges";

export function TaskBoard({
  tasks, people, projects, canMove,
}: {
  tasks: Task[];
  people: Record<string, string>;
  projects?: Record<string, string>;
  /** Task ids the viewer may move (assignee, head, admin). */
  canMove: string[];
}) {
  const [optimistic, move] = useOptimistic(tasks, (state, m: { id: string; status: TaskStatus }) =>
    state.map((t) => (t.id === m.id ? { ...t, status: m.status, progress: m.status === "done" ? 100 : t.progress } : t)));
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const movable = new Set(canMove);

  function moveTo(id: string, status: TaskStatus) {
    setError(null);
    startTransition(async () => {
      move({ id, status });
      const res = await setTaskStatus(id, status);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="scroll-thin -mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
        {TASK_STATUSES.map((col) => {
          const items = optimistic.filter((t) => t.status === col.value);
          return (
            <section key={col.value}
              onDragOver={(e) => { e.preventDefault(); setOver(col.value); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault(); setOver(null);
                const id = e.dataTransfer.getData("text/task-id");
                if (id && movable.has(id)) moveTo(id, col.value);
              }}
              className={cn("flex w-64 shrink-0 flex-col rounded-xl bg-slate-100/70 p-2", over === col.value && "ring-2 ring-accent-200")}
              aria-label={col.label}>
              <h3 className="flex items-center justify-between px-1.5 pb-2 pt-1 text-xs font-semibold text-slate-600">
                {col.label}<span className="font-normal text-slate-400">{items.length}</span>
              </h3>
              <div className="flex min-h-16 flex-col gap-2">
                {items.map((t) => (
                  <article key={t.id} draggable={movable.has(t.id)}
                    onDragStart={(e) => e.dataTransfer.setData("text/task-id", t.id)}
                    className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm">
                    <Link href={`/tasks/${t.id}`} className="block text-sm font-medium text-slate-900 hover:text-accent-700">{t.title}</Link>
                    {t.project_id && projects?.[t.project_id] && <p className="mt-0.5 text-xs text-slate-500">{projects[t.project_id]}</p>}
                    <div className="mt-2 flex items-center gap-1.5">
                      <EffortChip effort={t.effort} />
                      <PriorityBadge priority={t.priority} />
                      <span className="ml-auto" title={t.assignee_id ? people[t.assignee_id] : "Unassigned"}>
                        <Avatar name={t.assignee_id ? people[t.assignee_id] ?? "?" : "?"} size="xs" />
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <DueText due={t.due_date} done={t.status === "done"} />
                      {movable.has(t.id) && (
                        <select aria-label="Move to" value={t.status} onChange={(e) => moveTo(t.id, e.target.value as TaskStatus)}
                          className="rounded border-0 bg-transparent py-0 text-xs text-slate-500 focus:ring-1 focus:ring-accent-200">
                          {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
