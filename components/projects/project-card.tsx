import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import { formatDate } from "@/lib/format";
import type { Project, ProjectProgress } from "@/lib/types";

const statusTone = { active: "accent", on_hold: "amber", completed: "green", archived: "slate" } as const;
const statusText = { active: "Active", on_hold: "On hold", completed: "Completed", archived: "Archived" };

export function ProjectCard({ project, progress, href }: { project: Project; progress?: ProjectProgress; href: string }) {
  return (
    <Link href={href} className="block rounded-xl border border-slate-200 bg-white p-4 hover:border-accent-200">
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium text-slate-900">{project.name}</p>
        <Badge tone={statusTone[project.status]}>{statusText[project.status]}</Badge>
      </div>
      {project.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{project.description}</p>}
      <ProgressBar value={progress?.progress ?? 0} showLabel className="mt-3" />
      <div className="mt-2 flex flex-wrap gap-x-3 text-xs text-slate-500">
        <span>{progress?.done_count ?? 0}/{progress?.task_count ?? 0} tasks done</span>
        {!!progress?.overdue_count && <span className="font-medium text-red-600">{progress.overdue_count} overdue</span>}
        {project.due_date && <span>Due {formatDate(project.due_date)}</span>}
      </div>
    </Link>
  );
}
