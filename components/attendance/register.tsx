import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { ATTENDANCE, ATTENDANCE_ORDER, dayOfWeek, totalsFor, type Cell } from "@/lib/attendance";

const DOW = ["S", "M", "T", "W", "T", "F", "S"];

export function CellBox({ cell, className }: { cell: Cell; className?: string }) {
  const base = "flex h-7 w-7 items-center justify-center rounded-md text-[12px] font-semibold tabular-nums";
  if (cell.kind === "mark") return <span className={cn(base, ATTENDANCE[cell.status].cell, className)} title={ATTENDANCE[cell.status].label}>{ATTENDANCE[cell.status].letter}</span>;
  if (cell.kind === "planned") return <span className={cn(base, "border border-dashed border-slate-300 font-medium text-slate-500", className)} title={`${ATTENDANCE[cell.status].label} (approved, not marked yet)`}>{ATTENDANCE[cell.status].letter}</span>;
  if (cell.kind === "off") return <span className={cn(base, "bg-slate-100 font-normal text-slate-400", className)} title={cell.reason}>{cell.holiday ? "H" : "–"}</span>;
  if (cell.kind === "empty") return <span className={cn(base, "font-normal text-slate-300", className)} title="Not marked">·</span>;
  return <span className={cn(base, className)} />;
}

export function RegisterLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
      {ATTENDANCE_ORDER.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5"><CellBox cell={{ kind: "mark", status: s }} className="h-5 w-5 text-[11px]" />{ATTENDANCE[s].label}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><CellBox cell={{ kind: "planned", status: "leave" }} className="h-5 w-5 text-[11px]" />Approved, not marked yet</span>
      <span className="inline-flex items-center gap-1.5"><CellBox cell={{ kind: "off", reason: "", holiday: true }} className="h-5 w-5 text-[11px]" />Holiday</span>
      <span className="inline-flex items-center gap-1.5"><CellBox cell={{ kind: "off", reason: "", holiday: false }} className="h-5 w-5 text-[11px]" />Weekly off</span>
    </div>
  );
}

/** People down the side, days across, totals at the end. Day headers open that day's marking. */
export function RegisterTable({
  people, days, today, cellsFor,
}: {
  people: { id: string; name: string; departments: string }[];
  days: string[];
  today: string;
  cellsFor: (uid: string) => Cell[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-[11px] text-slate-500">
            <th className="sticky left-0 z-10 min-w-44 bg-white px-5 py-2 text-left font-medium">Person</th>
            {days.map((d) => (
              <th key={d} className="px-[1px] py-1 text-center font-medium">
                {d <= today ? (
                  <Link href={`/attendance?date=${d}`} className="block rounded px-0.5 hover:bg-slate-100 hover:text-accent-700" title={`Mark ${d.slice(8, 10)}/${d.slice(5, 7)}`}>
                    <span className="block">{DOW[dayOfWeek(d)]}</span><span className="block tabular-nums text-slate-700">{Number(d.slice(8, 10))}</span>
                  </Link>
                ) : (
                  <span className="block px-0.5"><span className="block">{DOW[dayOfWeek(d)]}</span><span className="block tabular-nums">{Number(d.slice(8, 10))}</span></span>
                )}
              </th>
            ))}
            {ATTENDANCE_ORDER.map((s) => <th key={s} className="px-1.5 py-1 text-center font-medium" title={ATTENDANCE[s].label}>{ATTENDANCE[s].letter}</th>)}
            <th className="px-3 py-1 text-center font-medium" title="Working days so far with no mark">Not marked</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => {
            const cells = cellsFor(p.id);
            const t = totalsFor(cells, days, today);
            return (
              <tr key={p.id} className="[&>td]:border-t [&>td]:border-slate-100">
                <td className="sticky left-0 z-10 max-w-56 bg-white px-5 py-1.5">
                  <p className="truncate text-[13px] font-medium text-slate-900">{p.name}</p>
                  <p className="truncate text-[11px] text-slate-500">{p.departments}</p>
                </td>
                {cells.map((c, i) => <td key={days[i]} className="px-[1px] py-1.5"><CellBox cell={c} className="mx-auto" /></td>)}
                {ATTENDANCE_ORDER.map((s) => <td key={s} className="px-1.5 text-center text-[13px] tabular-nums text-slate-700">{t[s] || <span className="text-slate-300">0</span>}</td>)}
                <td className={cn("px-3 text-center text-[13px] tabular-nums", t.notMarked ? "font-medium text-amber-700" : "text-slate-300")}>{t.notMarked}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
