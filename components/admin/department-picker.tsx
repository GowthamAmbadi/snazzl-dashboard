"use client";
import { useState } from "react";
import { cn } from "@/components/ui/cn";

type Dept = { id: string; name: string };
export type Membership = { id: string; head: boolean };

/**
 * Pick one or more departments; tick "Head" on any of them. Posts `dept` (one per chosen
 * department) and `head` (one per department they head). Head needs membership first.
 */
export function DepartmentPicker({ departments, initial = [] }: { departments: Dept[]; initial?: Membership[] }) {
  const [chosen, setChosen] = useState<Map<string, boolean>>(() => new Map(initial.map((m) => [m.id, m.head])));
  const toggle = (id: string, on: boolean) => setChosen((c) => { const n = new Map(c); if (on) n.set(id, n.get(id) ?? false); else n.delete(id); return n; });
  const setHead = (id: string, head: boolean) => setChosen((c) => new Map(c).set(id, head));

  return (
    <div>
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {departments.map((d) => {
          const on = chosen.has(d.id);
          const head = chosen.get(d.id) ?? false;
          return (
            <div key={d.id} className={cn("flex items-center gap-3 border-t border-slate-100 px-3 py-2 first:border-t-0", on && "bg-accent-50/50")}>
              <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-sm text-slate-900">
                <input type="checkbox" name="dept" value={d.id} checked={on} onChange={(e) => toggle(d.id, e.target.checked)} className="h-4 w-4 accent-[#3446C8]" />
                {d.name}
              </label>
              <label className={cn("flex items-center gap-1.5 text-[13px]", on ? "cursor-pointer text-slate-700" : "text-slate-300")}>
                <input type="checkbox" name="head" value={d.id} checked={on && head} disabled={!on} onChange={(e) => setHead(d.id, e.target.checked)} className="h-3.5 w-3.5 accent-[#3446C8]" />
                Head
              </label>
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {chosen.size === 0 ? "No department (fine for a Super Admin only)." : `${chosen.size} department${chosen.size === 1 ? "" : "s"} selected.`} A department can have more than one head.
      </p>
    </div>
  );
}
