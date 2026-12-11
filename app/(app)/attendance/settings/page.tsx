import { AttendanceTabs } from "@/components/attendance/admin-tabs";
import { RemoveHolidayButton } from "@/components/attendance/leave-buttons";
import { HolidayForm, WeekOffForm } from "@/components/attendance/settings-forms";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { WEEKDAYS, dayOfWeek } from "@/lib/attendance";
import { getLeaveSettings } from "@/lib/attendance-data";
import { formatDate, todayIST } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Holidays & weekly off" };

export default async function AttendanceSettingsPage() {
  await requireSuperAdmin();
  const today = todayIST();
  const supabase = await createClient();
  const { weekOff, holidays } = await getLeaveSettings(supabase);
  const upcoming = holidays.filter((h) => h.day >= today);
  const past = holidays.filter((h) => h.day < today && h.day.slice(0, 4) === today.slice(0, 4)).reverse();

  const list = (items: typeof holidays) => (
    <ul className="divide-y divide-slate-100 border-t border-slate-100">
      {items.map((h) => (
        <li key={h.day} className="flex items-center gap-4 px-5 py-2.5">
          <span className="w-32 shrink-0 text-[13px] tabular-nums text-slate-500">{formatDate(h.day)} · {WEEKDAYS[dayOfWeek(h.day)].slice(0, 3)}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-slate-900">{h.name}</span>
          <RemoveHolidayButton day={h.day} />
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PageHeader title="Attendance" description="Weekly offs and holidays aren't counted as leave days and aren't pre-marked." />
      <AttendanceTabs active="/attendance/settings" />
      <Card className="mb-[18px]">
        <CardHeader title="Weekly off" description="The days the whole company is off every week." />
        <CardBody><WeekOffForm weekOff={weekOff} /></CardBody>
      </Card>
      <Card>
        <CardHeader title="Company holidays" description={upcoming.length ? `${upcoming.length} coming up` : "No holidays added yet"} />
        <CardBody><HolidayForm today={today} /></CardBody>
        {upcoming.length > 0 && list(upcoming)}
        {past.length > 0 && (
          <>
            <p className="px-5 pb-1 pt-4 text-xs font-medium uppercase tracking-wide text-slate-400">Earlier this year</p>
            {list(past)}
          </>
        )}
      </Card>
    </>
  );
}
