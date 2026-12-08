import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { Task } from "@/lib/types";
import { DueText, EffortChip, PriorityBadge, StatusBadge } from "./badges";

export interface Lookup { [id: string]: string }

export function TaskList({
  tasks, people, projects, departments, showAssignee = true, showDepartment = false, viewerId,
}: {
  tasks: Task[];
  people: Lookup;
  projects?: Lookup;
  departments?: Lookup;
  showAssignee?: boolean;
  showDepartment?: boolean;
  viewerId?: string;
}) {
  return (
    <div className="divide-y divide-slate-100">
      {tasks.map((t) => {
        const assignee = t.assignee_id ? people[t.assignee_id] ?? "Unknown" : "Unassigned";
        const done = t.status === "done";
        return (
          <Link key={t.id} href={`/tasks/${t.id}`} className="grid grid-cols-1 gap-2 px-5 py-3 hover:bg-slate-50 md:grid-cols-[minmax(10rem,1fr)_8rem_6.5rem_5rem_7rem] md:items-center md:gap-4">
            <div className="min-w-0">
              <div className="flex items-start gap-2">
                <EffortChip effort={t.effort} />
                <p className={`line-clamp-2 text-sm font-medium ${done ? "text-slate-400 line-through" : "text-slate-900"}`}>{t.title}</p>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-7 text-xs text-slate-500">
                {showDepartment && departments && <span>{departments[t.department_id]}</span>}
                {t.project_id && projects?.[t.project_id] && <span>{showDepartment ? "· " : ""}{projects[t.project_id]}</span>}
                {t.added_by_self && <Badge tone="orange">{t.created_by === viewerId ? "Added by me" : "Added by member"}</Badge>}
              </div>
            </div>
            <div className="flex items-center gap-2 pl-7 md:pl-0">
              {showAssignee && (
                <>
                  <Avatar name={assignee} size="xs" />
                  <span className="truncate text-sm text-slate-600">{assignee}</span>
                </>
              )}
            </div>
            <div className="flex gap-1.5 pl-7 md:pl-0"><StatusBadge status={t.status} /></div>
            <div className="flex items-center gap-2 pl-7 md:pl-0">
              <PriorityBadge priority={t.priority} />
            </div>
            <div className="space-y-1 pl-7 md:pl-0">
              <DueText due={t.due_date} done={done} />
              <ProgressBar value={t.progress} showLabel />
            </div>
          </Link>
        );
      })}
    </div>
  );
}
