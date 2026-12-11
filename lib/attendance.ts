// Attendance, leave and work from home: shared types and date helpers (server and browser).
import type { Tone } from "@/components/ui/badge";

export type RequestKind = "leave" | "wfh";
export type LeaveType = "personal" | "health" | "bereavement" | "other";
export type RequestStatus = "pending" | "approved" | "rejected" | "cancelled";
export type DayPart = "full" | "first_half" | "second_half";
export type AttendanceStatus = "present" | "wfh" | "half_day" | "leave" | "absent";

export interface LeaveRequest {
  id: string;
  user_id: string;
  kind: RequestKind;
  leave_type: LeaveType | null;
  day_part: DayPart;
  start_date: string;
  end_date: string;
  reason: string;
  status: RequestStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string;
  created_by: string | null;
  created_at: string;
}

export interface AttendanceMark {
  user_id: string;
  day: string;
  status: AttendanceStatus;
  marked_by: string | null;
  marked_at: string;
}

export interface Holiday { day: string; name: string }

export const LEAVE_TYPES: { value: LeaveType; label: string }[] = [
  { value: "personal", label: "Personal day off" },
  { value: "health", label: "Health" },
  { value: "bereavement", label: "Bereavement" },
  { value: "other", label: "Other" },
];
export const leaveTypeLabel = (t: LeaveType | null) => LEAVE_TYPES.find((x) => x.value === t)?.label ?? "";

export const DAY_PARTS: { value: DayPart; label: string }[] = [
  { value: "full", label: "Full day" },
  { value: "first_half", label: "First half" },
  { value: "second_half", label: "Second half" },
];

/** Status labels, the one-letter code shown in registers, the CSV code and a colour (always with the letter). */
export const ATTENDANCE: Record<AttendanceStatus, { label: string; letter: string; csv: string; cell: string; tone: Tone }> = {
  present:  { label: "Present",  letter: "P", csv: "P",   cell: "bg-emerald-50 text-emerald-800", tone: "green" },
  wfh:      { label: "WFH",      letter: "W", csv: "WFH", cell: "bg-sky-50 text-sky-800",         tone: "blue" },
  half_day: { label: "Half day", letter: "½", csv: "HD",  cell: "bg-amber-50 text-amber-800",     tone: "amber" },
  leave:    { label: "Leave",    letter: "L", csv: "L",   cell: "bg-violet-50 text-violet-800",   tone: "violet" },
  absent:   { label: "Absent",   letter: "A", csv: "A",   cell: "bg-red-50 text-red-700",         tone: "red" },
};
export const ATTENDANCE_ORDER: AttendanceStatus[] = ["present", "wfh", "half_day", "leave", "absent"];

export const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: Tone }> = {
  pending: { label: "Waiting", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  cancelled: { label: "Cancelled", tone: "slate" },
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Day of week of a YYYY-MM-DD date: 0 = Sunday ... 6 = Saturday. */
export const dayOfWeek = (iso: string) => new Date(iso + "T00:00:00Z").getUTCDay();

const addDay = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Every date from start to end, inclusive. */
export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 400; d = addDay(d, 1)) out.push(d);
  return out;
}

/** "2026-12" -> every date in that month. */
export function monthDates(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return datesBetween(`${month}-01`, `${month}-${String(last).padStart(2, "0")}`);
}

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export const isMonth = (s: string | undefined | null): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const isDate = (s: string | undefined | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Why a day is not a working day ("Sunday", "Diwali"), or null for a working day. */
export function offReason(day: string, weekOff: number[], holidays: Map<string, string>): string | null {
  const h = holidays.get(day);
  if (h) return h;
  const dow = dayOfWeek(day);
  return weekOff.includes(dow) ? WEEKDAYS[dow] : null;
}

/** Working days a request takes (weekly offs and holidays don't count; a half day is 0.5). */
export function requestDays(r: Pick<LeaveRequest, "start_date" | "end_date" | "day_part">, weekOff: number[], holidays: Map<string, string>, within?: { from: string; to: string }): number {
  const from = within && within.from > r.start_date ? within.from : r.start_date;
  const to = within && within.to < r.end_date ? within.to : r.end_date;
  if (to < from) return 0;
  const n = datesBetween(from, to).filter((d) => !offReason(d, weekOff, holidays)).length;
  return r.day_part === "full" ? n : n * 0.5;
}

export const covers = (r: Pick<LeaveRequest, "start_date" | "end_date">, day: string) => r.start_date <= day && day <= r.end_date;

/** What approved leave/WFH says a person's status is on a day (used to pre-fill attendance). */
export function plannedStatus(approved: LeaveRequest[], day: string): AttendanceStatus | null {
  const today = approved.filter((r) => covers(r, day));
  if (!today.length) return null;
  const leave = today.filter((r) => r.kind === "leave");
  if (leave.some((r) => r.day_part === "full")) return "leave";
  if (leave.length) return "half_day";
  return "wfh";
}

/** "Leave · Health", "WFH", "Leave · Other: passport" */
export function requestTitle(r: Pick<LeaveRequest, "kind" | "leave_type">): string {
  return r.kind === "wfh" ? "Work from home" : `Leave · ${leaveTypeLabel(r.leave_type)}`;
}

const short = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const withYear = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmt = (d: string, year: boolean) => (year ? withYear : short).format(new Date(d + "T00:00:00Z"));

/** "12 Dec", "12–14 Dec 2026", "12 Dec (first half)" */
export function requestDates(r: Pick<LeaveRequest, "start_date" | "end_date" | "day_part">, currentYear?: string): string {
  const year = !currentYear || r.start_date.slice(0, 4) !== currentYear || r.end_date.slice(0, 4) !== currentYear;
  const part = r.day_part === "first_half" ? " (first half)" : r.day_part === "second_half" ? " (second half)" : "";
  if (r.start_date === r.end_date) return fmt(r.start_date, year) + part;
  return `${fmt(r.start_date, false)} – ${fmt(r.end_date, year)}`;
}

export const dayCount = (n: number) => `${n % 1 ? n.toFixed(1) : n} working day${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------------------
// Register cells (screen and download use the same rules)
// ---------------------------------------------------------------------------
export type Cell =
  | { kind: "mark"; status: AttendanceStatus }
  | { kind: "planned"; status: AttendanceStatus }
  | { kind: "off"; reason: string; holiday: boolean }
  | { kind: "empty" }
  | { kind: "future" };

/** What one person's day looks like in the register. */
export function cellFor(
  uid: string, day: string, today: string,
  d: { markMap: Map<string, AttendanceMark>; approvedBy: Map<string, LeaveRequest[]>; weekOff: number[]; holidayMap: Map<string, string> },
): Cell {
  const mark = d.markMap.get(`${uid}|${day}`);
  if (mark) return { kind: "mark", status: mark.status };
  const off = offReason(day, d.weekOff, d.holidayMap);
  if (off) return { kind: "off", reason: off, holiday: d.holidayMap.has(day) };
  const planned = plannedStatus(d.approvedBy.get(uid) ?? [], day);
  if (planned) return { kind: "planned", status: planned };
  return day > today ? { kind: "future" } : { kind: "empty" };
}

/** Marked-day totals per status, plus working days so far that nobody marked. */
export function totalsFor(cells: Cell[], days: string[], today: string) {
  const t = Object.fromEntries(ATTENDANCE_ORDER.map((s) => [s, 0])) as Record<AttendanceStatus, number>;
  let notMarked = 0;
  cells.forEach((c, i) => {
    if (c.kind === "mark") t[c.status] += 1;
    else if ((c.kind === "empty" || c.kind === "planned") && days[i] <= today) notMarked += 1;
  });
  return { ...t, notMarked };
}

