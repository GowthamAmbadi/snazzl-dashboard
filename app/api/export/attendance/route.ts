import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { displayName, getViewer } from "@/lib/viewer";
import {
  ATTENDANCE, ATTENDANCE_ORDER, DAY_PARTS, LEAVE_TYPES, WEEKDAYS, cellFor, isMonth, monthLabel, requestDays, requestTitle, totalsFor,
} from "@/lib/attendance";
import { getMonthRegister } from "@/lib/attendance-data";
import { todayIST } from "@/lib/format";

/**
 * The month's attendance sheet as CSV (opens in Excel), for Super Admins. Runs as the
 * signed-in user, so the database's access rules apply.
 *   Part 1: one row per person, one column per day (P, WFH, HD, L, A; H = holiday,
 *           WO = weekly off; blank = not marked), totals, and approved leave by type.
 *   Part 2: every approved leave / WFH request that touches the month.
 */
export async function GET(request: NextRequest) {
  const v = await getViewer();
  if (!v?.isSuperAdmin) return new NextResponse("Not allowed", { status: 403 });
  const month = request.nextUrl.searchParams.get("month") ?? "";
  if (!isMonth(month)) return new NextResponse("Bad month", { status: 400 });
  const today = todayIST();
  const supabase = await createClient();
  const data = await getMonthRegister(supabase, month);
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const deptsOf = (uid: string) => data.members.filter((m) => m.user_id === uid).map((m) => deptName.get(m.department_id)).filter(Boolean).join(", ");
  const people = [...data.people].sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const within = { from: data.from, to: data.to };
  const dayHead = data.days.map((d) => `${d.slice(8, 10)} ${WEEKDAYS[new Date(d + "T00:00:00Z").getUTCDay()].slice(0, 3)}`);

  const header = ["Name", "Email", "Department", ...dayHead,
    ...ATTENDANCE_ORDER.map((s) => ATTENDANCE[s].label), "Not marked",
    ...LEAVE_TYPES.map((t) => `Approved leave: ${t.label} (days)`), "Approved WFH (days)"];
  const lines = people.map((p) => {
    const cells = data.days.map((d) => cellFor(p.id, d, today, data));
    const t = totalsFor(cells, data.days, today);
    const mine = data.approvedBy.get(p.id) ?? [];
    const daysOf = (f: (r: (typeof mine)[number]) => boolean) =>
      mine.filter(f).reduce((s, r) => s + requestDays(r, data.weekOff, data.holidayMap, within), 0);
    return [
      displayName(p) + (p.active ? "" : " (inactive)"), p.email, deptsOf(p.id),
      ...cells.map((c) => (c.kind === "mark" ? ATTENDANCE[c.status].csv : c.kind === "off" ? (c.holiday ? "H" : "WO") : "")),
      ...ATTENDANCE_ORDER.map((s) => t[s]), t.notMarked,
      ...LEAVE_TYPES.map((lt) => daysOf((r) => r.kind === "leave" && r.leave_type === lt.value)),
      daysOf((r) => r.kind === "wfh"),
    ];
  });

  const name = new Map(data.people.map((p) => [p.id, displayName(p)]));
  const reqHeader = ["Name", "Type", "From", "To", "Part of day", "Working days in month", "Reason / note", "Approved by"];
  const reqLines = [...data.approved]
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || (name.get(a.user_id) ?? "").localeCompare(name.get(b.user_id) ?? ""))
    .map((r) => [
      name.get(r.user_id) ?? "", requestTitle(r), dmy(r.start_date), dmy(r.end_date), DAY_PARTS.find((x) => x.value === r.day_part)?.label ?? "",
      requestDays(r, data.weekOff, data.holidayMap, within), r.reason, r.decided_by ? name.get(r.decided_by) ?? "" : "",
    ]);

  const legend = ["Codes: P = Present, WFH = Work from home, HD = Half day, L = Leave, A = Absent, H = Holiday, WO = Weekly off, blank = not marked"];
  const rows: unknown[][] = [
    [`Snazzl. attendance · ${monthLabel(month)}`], legend, [],
    header, ...lines, [], [],
    [`Approved leave and WFH · ${monthLabel(month)}`], reqHeader, ...reqLines,
  ];
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="snazzl-attendance-${month}.csv"`,
      "cache-control": "no-store",
    },
  });
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Quotes a CSV cell and neutralises spreadsheet formulas (=, +, -, @). */
function cell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
