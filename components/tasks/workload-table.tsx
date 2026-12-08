import { Avatar } from "@/components/ui/avatar";
import type { WorkloadRow } from "@/lib/queries";
import { displayName } from "@/lib/viewer";

export function WorkloadTable({ rows }: { rows: WorkloadRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.openEffort));
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
            <th className="px-5 py-2 font-medium">Person</th>
            <th className="px-3 py-2 font-medium">Open load</th>
            <th className="px-3 py-2 text-right font-medium">Open</th>
            <th className="px-3 py-2 text-right font-medium">Overdue</th>
            <th className="px-3 py-2 text-right font-medium">Blocked</th>
            <th className="px-5 py-2 text-right font-medium">Done this week</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map((r) => (
            <tr key={r.person.id}>
              <td className="px-5 py-2.5">
                <div className="flex items-center gap-2">
                  <Avatar name={displayName(r.person)} url={r.person.avatar_url} size="xs" />
                  <span className="truncate text-slate-800">{displayName(r.person)}</span>
                </div>
              </td>
              <td className="w-40 px-3 py-2.5">
                <div className="h-1.5 rounded-full bg-slate-100" title={`${r.openEffort} effort points open`}>
                  <div className="h-full rounded-full bg-accent-500" style={{ width: `${(r.openEffort / max) * 100}%` }} />
                </div>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{r.open}</td>
              <td className={`px-3 py-2.5 text-right tabular-nums ${r.overdue ? "font-medium text-red-600" : "text-slate-400"}`}>{r.overdue}</td>
              <td className={`px-3 py-2.5 text-right tabular-nums ${r.blocked ? "font-medium text-red-600" : "text-slate-400"}`}>{r.blocked}</td>
              <td className="px-5 py-2.5 text-right tabular-nums">{r.doneThisWeek}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-5 py-2 text-xs text-slate-400">Open load counts effort: S = 1, M = 2, L = 3.</p>
    </div>
  );
}
