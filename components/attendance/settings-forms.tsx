"use client";
import { addHoliday, saveWeekOff } from "@/app/(app)/leave/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { DateField } from "@/components/ui/date-field";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { WEEKDAYS } from "@/lib/attendance";

// Monday first, the way the week is shown everywhere else.
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function WeekOffForm({ weekOff }: { weekOff: number[] }) {
  return (
    <ActionForm action={saveWeekOff} className="space-y-4">
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {ORDER.map((d) => <Checkbox key={d} name="week_off" value={String(d)} defaultChecked={weekOff.includes(d)} label={WEEKDAYS[d]} />)}
      </div>
      <SubmitButton size="sm" pendingText="Saving…">Save weekly off</SubmitButton>
    </ActionForm>
  );
}

export function HolidayForm({ today }: { today: string }) {
  return (
    <ActionForm action={addHoliday} resetOnSuccess className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-start">
      <Field label="Date" htmlFor="hf-day"><DateField id="hf-day" name="day" required value="" today={today} /></Field>
      <Field label="Name" htmlFor="hf-name"><Input id="hf-name" name="name" required maxLength={100} placeholder="e.g. Diwali" /></Field>
      <div className="sm:pt-[26px]"><SubmitButton pendingText="Adding…">Add holiday</SubmitButton></div>
    </ActionForm>
  );
}
