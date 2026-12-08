import { CircleAlert, TriangleAlert } from "lucide-react";
import { usageLevel } from "@/lib/money";

// Meter: the fill carries severity (accent -> warning at 80% -> critical at 100%) on a lighter
// track of the same ramp; the level is also written out with an icon, never colour alone.
const FILL = { none: "#3446C8", ok: "#3446C8", warning: "#fbb315", over: "#dc3c3d" };
const TRACK = { none: "#eef0fb", ok: "#eef0fb", warning: "#fef3d6", over: "#fbe3e3" };

export function BudgetMeter({ spent, planned, compact }: { spent: number; planned: number; compact?: boolean }) {
  const level = usageLevel(spent, planned);
  const pct = planned > 0 ? Math.round((spent / planned) * 100) : spent > 0 ? 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full" style={{ background: TRACK[level] }}
        role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% of budget used`}>
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: FILL[level] }} />
      </div>
      <span className="w-11 text-right text-xs tabular-nums text-slate-600">{planned > 0 ? `${pct}%` : "–"}</span>
      {!compact && level === "warning" && <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700"><TriangleAlert className="h-3.5 w-3.5" />80%+</span>}
      {!compact && level === "over" && <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700"><CircleAlert className="h-3.5 w-3.5" />{planned > 0 ? "Over" : "No budget"}</span>}
    </div>
  );
}
