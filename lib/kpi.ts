// KPI helpers shared by pages. Status rules are simple and stated on screen:
// on track = at or better than target; at risk = within 80%; off track = worse.
export type KpiPeriod = "weekly" | "monthly" | "quarterly";
export type KpiDirection = "higher_better" | "lower_better";
export type KpiSource = "manual" | "tasks_completed" | "on_time_pct" | "effort_delivered";
export type KpiScope = "department" | "person";
export type TargetSource = "manual" | "tasks_completed" | "effort_points";
export type KpiStatus = "on_track" | "at_risk" | "off_track" | "no_data";

export interface Kpi {
  id: string;
  department_id: string;
  scope: KpiScope;
  owner_id: string | null;
  name: string;
  unit: string;
  period: KpiPeriod;
  target: number;
  direction: KpiDirection;
  source: KpiSource;
  what_is_counted: string;
  formula: string;
  period_definition: string;
  active: boolean;
}

export interface KpiPoint { period_start: string; actual: number | null }

export const PERIOD_LABEL: Record<KpiPeriod, string> = { weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly" };
export const SOURCE_LABEL: Record<KpiSource, string> = {
  manual: "Entered by hand",
  tasks_completed: "Auto: tasks completed",
  on_time_pct: "Auto: on-time %",
  effort_delivered: "Auto: effort delivered",
};
export const SOURCE_HINT: Record<KpiSource, { unit: string; counted: string; formula: string }> = {
  manual: { unit: "", counted: "", formula: "" },
  tasks_completed: { unit: "tasks", counted: "Tasks marked Done in the period", formula: "Count of tasks whose completion date falls in the period" },
  on_time_pct: { unit: "%", counted: "Tasks finished in the period that had a due date", formula: "Finished on or before the due date ÷ all finished with a due date × 100" },
  effort_delivered: { unit: "points", counted: "Effort of tasks finished in the period (S = 1, M = 2, L = 3)", formula: "Sum of effort points of tasks marked Done in the period" },
};
export const TARGET_SOURCE_LABEL: Record<TargetSource, string> = {
  manual: "Logged by the person",
  tasks_completed: "Auto: tasks completed",
  effort_points: "Auto: effort points (S1, M2, L3)",
};

export function kpiStatus(actual: number | null | undefined, target: number, direction: KpiDirection): KpiStatus {
  if (actual === null || actual === undefined || Number.isNaN(actual)) return "no_data";
  if (direction === "higher_better") {
    if (target <= 0) return "on_track";
    const r = actual / target;
    return r >= 1 ? "on_track" : r >= 0.8 ? "at_risk" : "off_track";
  }
  if (actual <= target) return "on_track";
  return actual <= target * 1.25 ? "at_risk" : "off_track";
}

/** Latest period that has a value (current period first for automatic KPIs). */
export function latestPoint(points: KpiPoint[]): KpiPoint | undefined {
  for (let i = points.length - 1; i >= 0; i--) if (points[i].actual !== null) return points[i];
  return undefined;
}

export function formatKpiValue(v: number | null | undefined, unit: string): string {
  if (v === null || v === undefined) return "–";
  const n = Number(v);
  const s = Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toLocaleString("en-IN", { maximumFractionDigits: 1 });
  if (!unit) return s;
  if (unit === "%") return `${s}%`;
  if (unit === "₹" || unit.toUpperCase() === "INR") return `₹${s}`;
  return `${s} ${unit}`;
}

/** Start of the period containing `date` (YYYY-MM-DD), matching the database's kpi_period_start. */
export function periodStart(period: KpiPeriod, date: string): string {
  const d = new Date(date + "T00:00:00Z");
  if (period === "weekly") {
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  } else if (period === "monthly") {
    d.setUTCDate(1);
  } else {
    d.setUTCDate(1);
    d.setUTCMonth(Math.floor(d.getUTCMonth() / 3) * 3);
  }
  return d.toISOString().slice(0, 10);
}

const mon = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
const monYear = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const dayMon = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export function periodLabel(period: KpiPeriod, start: string, long = false): string {
  const d = new Date(start + "T00:00:00Z");
  if (period === "weekly") return long ? `Week of ${dayMon.format(d)}` : dayMon.format(d);
  if (period === "monthly") return long ? monYear.format(d).replace(" ", " 20") : mon.format(d);
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  return `Q${q} ${long ? d.getUTCFullYear() : String(d.getUTCFullYear()).slice(2)}`;
}
