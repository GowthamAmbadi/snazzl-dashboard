"use client";
import { useState } from "react";
import { applyLeave } from "@/app/(app)/leave/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { DateField } from "@/components/ui/date-field";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";
import { DAY_PARTS, LEAVE_TYPES, dayCount, offReason, requestDays, type DayPart, type LeaveType, type RequestKind } from "@/lib/attendance";
import { addDays } from "@/lib/format";

/**
 * Apply for leave or work from home. With `people`, a Super Admin records it for someone
 * (approved at once).
 */
export function LeaveForm({
  today, weekOff, holidays, people,
}: {
  today: string;
  weekOff: number[];
  holidays: [string, string][];
  people?: { id: string; name: string }[];
}) {
  const [kind, setKind] = useState<RequestKind>("leave");
  const [type, setType] = useState<LeaveType | "">("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [part, setPart] = useState<DayPart>("full");
  const holidayMap = new Map(holidays);
  const single = !!from && (!to || to === from);
  const days = from && (to || from) >= from ? requestDays({ start_date: from, end_date: to || from, day_part: single ? part : "full" }, weekOff, holidayMap) : 0;
  const singleOff = single && from ? offReason(from, weekOff, holidayMap) : null;

  return (
    <ActionForm action={applyLeave} resetOnSuccess className="space-y-4"
      onSuccess={() => { setKind("leave"); setType(""); setFrom(today); setTo(today); setPart("full"); }}>
      {people && (
        <Field label="Person" htmlFor="lf-person">
          <Select id="lf-person" name="user_id" required defaultValue="">
            <option value="" disabled>Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
      )}

      <div>
        <p className="mb-1.5 text-[13px] font-medium text-slate-600">{people ? "What is it?" : "What do you need?"}</p>
        <input type="hidden" name="kind" value={kind} />
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Leave or work from home">
          {([["leave", "Leave"], ["wfh", "Work from home"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={cn("h-10 rounded-lg border text-sm font-medium transition-colors",
                kind === k ? "border-accent-600 bg-accent-50 text-accent-700" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300")}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {kind === "leave" && (
        <Field label="Type of leave" htmlFor="lf-type">
          <Select id="lf-type" name="leave_type" required value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            <option value="" disabled>Choose…</option>
            {LEAVE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From" htmlFor="lf-from">
          <DateField id="lf-from" name="start_date" label="From" required value={from} today={today}
            min={addDays(today, -60)} max={addDays(today, 365)}
            onChange={(d) => { setFrom(d); if (d && (!to || to < d)) setTo(d); }} />
        </Field>
        <Field label="To" htmlFor="lf-to">
          <DateField key={from} id="lf-to" name="end_date" label="To" required value={to} today={today}
            min={from || undefined} max={addDays(today, 365)} onChange={setTo} />
        </Field>
      </div>

      {single && (
        <Field label="How much of the day?" htmlFor="lf-part">
          <Select id="lf-part" name="day_part" value={part} onChange={(e) => setPart(e.target.value as DayPart)}>
            {DAY_PARTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
      )}

      {kind === "leave" && type === "other" ? (
        <Field label="What is the leave for?" htmlFor="lf-reason">
          <Input id="lf-reason" name="reason" required maxLength={1000} placeholder="e.g. Passport appointment" />
        </Field>
      ) : (
        <Field label="Note (optional)" htmlFor="lf-note">
          <Textarea id="lf-note" name="reason" rows={2} maxLength={1000} placeholder={kind === "wfh" ? "e.g. Waiting for a delivery at home" : "Anything the Super Admin should know"} />
        </Field>
      )}

      {from && (
        <p className={cn("rounded-lg px-3 py-2 text-[13px]", singleOff ? "bg-amber-50 text-amber-800" : "bg-slate-50 text-slate-600")}>
          {singleOff ? `${singleOff} is already a day off.` : `${dayCount(days)}. Weekly offs and holidays aren't counted.`}
        </p>
      )}

      <SubmitButton pendingText="Sending…">{people ? "Record (approved)" : "Send request"}</SubmitButton>
    </ActionForm>
  );
}
