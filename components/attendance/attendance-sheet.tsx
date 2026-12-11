"use client";
import { useMemo, useState } from "react";
import { saveAttendance } from "@/app/(app)/leave/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { ATTENDANCE, ATTENDANCE_ORDER, type AttendanceStatus } from "@/lib/attendance";

export interface SheetRow {
  id: string;
  name: string;
  departments: string;
  saved: AttendanceStatus | null;
  /** From approved leave / WFH, e.g. { status: "leave", label: "Leave · Health" }. */
  planned: { status: AttendanceStatus; label: string } | null;
}

type Choice = AttendanceStatus | "";

/**
 * One day's attendance. Everyone starts as Present (or what their approved leave/WFH says);
 * the Super Admin changes the exceptions and saves once. On a weekly off or holiday nobody
 * is pre-selected.
 */
export function AttendanceSheet({ date, rows, offDay }: { date: string; rows: SheetRow[]; offDay: string | null }) {
  const initial = useMemo(() => Object.fromEntries(rows.map((r) => [r.id, (r.saved ?? r.planned?.status ?? (offDay ? "" : "present")) as Choice])), [rows, offDay]);
  const [marks, setMarks] = useState<Record<string, Choice>>(initial);
  const set = (id: string, v: Choice) => setMarks((m) => ({ ...m, [id]: v }));
  const unsaved = rows.filter((r) => (marks[r.id] || null) !== r.saved).length;
  const counts = ATTENDANCE_ORDER.map((s) => [s, rows.filter((r) => marks[r.id] === s).length] as const).filter(([, n]) => n > 0);
  const notMarked = rows.filter((r) => !marks[r.id]).length;

  return (
    <ActionForm action={saveAttendance}>
      <input type="hidden" name="date" value={date} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 px-5 pb-3">
        <p className="flex-1 text-[13px] text-slate-600">
          {counts.map(([s, n]) => `${n} ${ATTENDANCE[s].label.toLowerCase()}`).join(" · ") || "Nobody marked"}
          {notMarked > 0 && counts.length > 0 && ` · ${notMarked} not marked`}
        </p>
        <Button type="button" size="sm" variant="secondary"
          onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.id, r.planned?.status ?? "present"])))}>
          Everyone present
        </Button>
      </div>
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const v = marks[r.id] ?? "";
          const changed = (v || null) !== r.saved;
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5">
              {/* "none" clears a saved mark; blank leaves an unsaved person unmarked. */}
              <input type="hidden" name={`s_${r.id}`} value={v || (r.saved ? "none" : "")} />
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-medium text-slate-900">{r.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {r.departments || "No department"}
                  {r.planned && <span className="text-accent-700"> · {r.planned.label}</span>}
                  {changed && <span className="text-amber-700"> · {r.saved ? "Changed" : "Not saved yet"}</span>}
                </p>
              </div>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                {ATTENDANCE_ORDER.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={v === s} onClick={() => set(r.id, s)}
                    className={cn("h-8 rounded-full border px-3 text-[13px] font-medium transition-colors",
                      v === s ? cn("border-transparent", ATTENDANCE[s].cell, "ring-1 ring-inset ring-black/10") : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}>
                    {ATTENDANCE[s].label}
                  </button>
                ))}
                <button type="button" role="radio" aria-checked={!v} onClick={() => set(r.id, "")} title="Not marked"
                  className={cn("h-8 rounded-full border px-2.5 text-[13px] transition-colors",
                    !v ? "border-slate-400 bg-slate-100 text-slate-700" : "border-slate-200 bg-white text-slate-400 hover:border-slate-300")}>
                  –
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="sticky bottom-0 flex items-center justify-between gap-3 rounded-b-xl border-t border-slate-100 bg-white/95 px-5 py-3 backdrop-blur">
        <p className="text-[13px] text-slate-500">{unsaved ? `${unsaved} ${unsaved === 1 ? "change" : "changes"} not saved` : "All saved"}</p>
        <SubmitButton pendingText="Saving…">Save attendance</SubmitButton>
      </div>
    </ActionForm>
  );
}
