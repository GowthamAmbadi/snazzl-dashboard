"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Search } from "lucide-react";
import { previewInvitees, scheduleMeeting, type Invitee } from "@/app/(app)/meetings/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { DateField } from "@/components/ui/date-field";

type Dept = { id: string; name: string; count: number };
type Person = { id: string; name: string; email: string; dept: string };

const pill = (on: boolean) => cn("inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-[13px] font-medium transition-colors",
  on ? "border-accent-600 bg-accent-600 text-white" : "border-slate-200 bg-white text-slate-900 hover:border-slate-300");

/**
 * The sample's "Schedule a meet": choose Departments (pills; only those the organiser may invite
 * whole) or Individuals, set title/date/duration, and see the invitee list update before sending.
 */
export function ScheduleMeetingForm({ departments, people, today }: { departments: Dept[]; people: Person[]; today: string }) {
  const [mode, setMode] = useState<"departments" | "individuals">(departments.length ? "departments" : "individuals");
  const [depts, setDepts] = useState<string[]>([]);
  const [users, setUsers] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<Invitee[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [checking, start] = useTransition();
  const deptName = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);
  const shown = people.filter((p) => !query || `${p.name} ${p.email} ${p.dept}`.toLowerCase().includes(query.toLowerCase())).slice(0, 60);
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  // The invitee list follows the selection; the database applies the invite rules.
  useEffect(() => {
    start(async () => {
      if (!depts.length && !users.length) { setPreview([]); setError(null); return; }
      const r = await previewInvitees(depts, users);
      if (r.error) { setError(r.error); setPreview([]); } else { setError(null); setPreview(r.invitees ?? []); }
    });
  }, [depts, users]);

  return (
    <ActionForm action={scheduleMeeting} resetOnSuccess onSuccess={() => { setDepts([]); setUsers([]); }} className="space-y-4">
      {depts.map((id) => <input key={id} type="hidden" name="department_ids" value={id} />)}
      {users.map((id) => <input key={id} type="hidden" name="user_ids" value={id} />)}

      <div>
        <p className="mb-2 text-[13px] text-slate-500">Who is invited?</p>
        <div className="flex gap-2">
          {departments.length > 0 && <button type="button" className={pill(mode === "departments")} onClick={() => setMode("departments")}>Departments</button>}
          <button type="button" className={pill(mode === "individuals")} onClick={() => setMode("individuals")}>Individuals</button>
        </div>
      </div>

      {mode === "departments" ? (
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          {departments.length > 1 && (
            <button type="button" className={pill(departments.every((d) => depts.includes(d.id)))}
              onClick={() => setDepts(departments.every((d) => depts.includes(d.id)) ? [] : departments.map((d) => d.id))}>All departments</button>
          )}
          {departments.map((d) => (
            <button key={d.id} type="button" aria-pressed={depts.includes(d.id)} className={pill(depts.includes(d.id))} onClick={() => toggle(depts, setDepts, d.id)}>
              {d.name} <span className="ml-1.5 text-xs opacity-70">{d.count}</span>
            </button>
          ))}
        </div>
      ) : (
        <div>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, email or department" className="pl-9" aria-label="Search people" />
          </div>
          <div className="scroll-thin max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 p-2">
            {shown.map((p) => (
              <label key={p.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={users.includes(p.id)} onChange={() => toggle(users, setUsers, p.id)} className="h-4 w-4 accent-[#3446C8]" aria-label={p.name} />
                <span className="flex-1 truncate">{p.name}</span>
                <span className="truncate text-xs text-slate-500">{p.dept}</span>
              </label>
            ))}
            {!shown.length && <p className="px-2 py-1 text-sm text-slate-500">No one matches.</p>}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.7fr)]">
        <Field label="Title" htmlFor="sm-title"><Input id="sm-title" name="title" required placeholder="e.g. Team meeting" /></Field>
        <Field label="Date" htmlFor="sm-date"><DateField id="sm-date" name="date" required value={today} min={today} /></Field>
        <Field label="Time (IST)" htmlFor="sm-time"><Input id="sm-time" name="time" type="time" required defaultValue="11:00" /></Field>
        <Field label="Duration" htmlFor="sm-dur">
          <Select id="sm-dur" name="duration" defaultValue="30">
            {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Agenda (optional)" htmlFor="sm-desc"><Textarea id="sm-desc" name="description" rows={2} /></Field>

      <div>
        <p className="mb-1 text-sm font-semibold">{checking ? "Checking…" : `${preview.length} ${preview.length === 1 ? "person" : "people"} invited`}</p>
        {error && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {preview.length > 0 && (
          <ul className="scroll-thin max-h-56 overflow-y-auto">
            {preview.map((i) => (
              <li key={i.user_id} className="flex justify-between gap-3 border-t border-slate-100 py-2 text-sm">
                <span className="truncate">{i.full_name || i.email} · <span className="text-slate-500">{i.via_department_id ? deptName.get(i.via_department_id) : "individual"}</span></span>
                <span className="truncate text-slate-500">{i.email}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {preview.length > 0 && !error && <SubmitButton size="lg" pendingText="Sending…">Send invite with Meet link</SubmitButton>}
    </ActionForm>
  );
}
