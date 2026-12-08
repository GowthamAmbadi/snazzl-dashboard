import { CircleAlert, CircleCheck, CircleDashed, CircleDot, Eye } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { dueLabel } from "@/lib/format";
import type { TaskPriority, TaskStatus } from "@/lib/types";
import { priorityLabel, statusLabel } from "@/lib/types";

const statusTone: Record<TaskStatus, Tone> = {
  todo: "slate", in_progress: "accent", in_review: "violet", blocked: "red", done: "green",
};
const statusIcon = { todo: CircleDashed, in_progress: CircleDot, in_review: Eye, blocked: CircleAlert, done: CircleCheck };

export function StatusBadge({ status }: { status: TaskStatus }) {
  const Icon = statusIcon[status];
  return <Badge tone={statusTone[status]}><Icon className="h-3 w-3" aria-hidden />{statusLabel(status)}</Badge>;
}

const priorityTone: Record<TaskPriority, Tone> = { low: "slate", medium: "blue", high: "amber", urgent: "red" };
export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return <Badge tone={priorityTone[priority]}>{priorityLabel(priority)}</Badge>;
}

export function DueText({ due, done }: { due: string | null; done?: boolean }) {
  if (!due) return <span className="text-xs text-slate-400">No due date</span>;
  const l = dueLabel(due);
  const tone = done ? "text-slate-500" : l.tone === "overdue" ? "font-medium text-red-600" : l.tone === "soon" ? "text-amber-700" : "text-slate-500";
  return <span className={`text-xs ${tone}`}>{done ? l.text.replace(/\d+ days? overdue/, "Was due") : l.text}</span>;
}

export function EffortChip({ effort }: { effort: "S" | "M" | "L" }) {
  return (
    <span title={`Effort ${effort}`} className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-200 text-[10px] font-semibold text-slate-600">
      {effort}
    </span>
  );
}
