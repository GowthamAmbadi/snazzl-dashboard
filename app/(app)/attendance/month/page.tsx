import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { AttendanceTabs } from "@/components/attendance/admin-tabs";
import { RegisterLegend, RegisterTable } from "@/components/attendance/register";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { cellFor, isMonth, monthLabel, shiftMonth } from "@/lib/attendance";
import { getMonthRegister } from "@/lib/attendance-data";
import { todayIST } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Attendance register" };

/** The month at a glance for Super Admins, with the attendance sheet download. */
export default async function AttendanceMonthPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const v = await requireSuperAdmin();
  const sp = await searchParams;
  const today = todayIST();
  const thisMonth = today.slice(0, 7);
  const month = isMonth(sp.m) ? sp.m : thisMonth;
  const supabase = await createClient();
  const data = await getMonthRegister(supabase, month);
  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const people = data.people
    .map((p) => ({
      id: p.id,
      name: displayName(p) + (p.active ? "" : " (inactive)"),
      departments: data.members.filter((m) => m.user_id === p.id).map((m) => deptName.get(m.department_id)).filter(Boolean).join(", "),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cellsFor = (uid: string) => data.days.map((d) => cellFor(uid, d, today, data));
  const done = month < thisMonth;

  return (
    <>
      <PageHeader title="Attendance" description="The month at a glance. Click a date to mark or correct that day."
        actions={
          <a href={`/api/export/attendance?month=${month}`} className={buttonClass("primary", "md")} download>
            <Download className="h-4 w-4" /> Download {monthLabel(month)} sheet
          </a>
        } />
      <AttendanceTabs active="/attendance/month" />
      <Card>
        <CardHeader
          title={monthLabel(month)}
          description={done ? "Complete month" : month === thisMonth ? "This month so far" : "Upcoming month: only approved leave and WFH so far"}
          action={
            <div className="flex items-center gap-2">
              <Link href={`/attendance/month?m=${shiftMonth(month, -1)}`} className={buttonClass("secondary", "sm", "w-8 px-0")} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
              {month !== thisMonth && <Link href="/attendance/month" className={buttonClass("secondary", "sm")}>This month</Link>}
              <Link href={`/attendance/month?m=${shiftMonth(month, 1)}`} className={buttonClass("secondary", "sm", "w-8 px-0")} aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
            </div>
          } />
        <CardBody className="pb-3"><RegisterLegend /></CardBody>
        <div className="pb-3">
          <RegisterTable people={people} days={data.days} today={today} cellsFor={cellsFor} />
        </div>
      </Card>
    </>
  );
}
