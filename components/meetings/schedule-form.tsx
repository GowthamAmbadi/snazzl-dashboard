"use client";
import { useMemo, useState, useTransition } from "react";
import { Search, Users } from "lucide-react";
import { previewInvitees, scheduleMeeting, type Invitee } from "@/app/(app)/meetings/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";

type Dept = { id: string; name: string; count: number };
type Person = { id: string; name: string; email: string; dept: string };

/**
 * Invite whole departments (only those the organiser may invite) and/or individual people.
 * The full invitee list is shown before anything is sent.
 */
export function ScheduleMeetingForm({ departments, people, today }: { departments: Dept[]; people: Person[]; today: string }) {
  const [depts, setDepts] = useState<string[]>([]);
  const [users, setUsers] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<Invitee[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const deptName = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);

  const shown = people.filter((p) => !query || `${p.name} ${p.email} ${p.dept}`.toLowerCase().includes(query.toLowerCase())).slice(0, 50);
  const changed = () => { setPreview(null); setError(null); };
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => { set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]); changed(); };

  function review() {
    start(async () => {
      const r = await previewInvitees(depts, users);
      if (r.error) { setError(r.error); setPreview(null); } else { setError(null); setPreview(r.invitees ?? []); }
    });
  }

  return (
    <ActionForm action={scheduleMeeting} resetOnSuccess onSuccess={() => { setDepts([]); setUsers([]); setPreview(null); }} className="space-y-4">
      <Field label="Title" htmlFor="sm-title"><Input id="sm-title" name="title" required placeholder="e.g. Weekly sync" /></Field>
      <Field label="Date" htmlFor="sm-date"><Input id="sm-date" name="date" type="date" required min={today} defaultValue={today} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start (IST)" htmlFor="sm-time"><Input id="sm-time" name="time" type="time" required defaultValue="11:00" /></Field>
        <Field label="Duration" htmlFor="sm-dur">
          <Select id="sm-dur" name="duration" defaultValue="30">
            {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h${m % 60 ? " 30" : ""}`}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Agenda (optional)" htmlFor="sm-desc"><Textarea id="sm-desc" name="description" rows={2} /></Field>

      {departments.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-slate-600">Invite whole departments</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {departments.map((d) => (
              <Checkbox key={d.id} name="department_ids" value={d.id} checked={depts.includes(d.id)}
                onChange={() => toggle(depts, setDepts, d.id)} label={`${d.name} (${d.count})`} />
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-slate-600">Invite people{users.length ? ` · ${users.length} picked` : ""}</legend>
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, email or department" className="pl-8" aria-label="Search people" />
        </div>
        <div className="scroll-thin max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
          {shown.map((p) => (
            <label key={p.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-slate-50">
              <input type="checkbox" name="user_ids" value={p.id} checked={users.includes(p.id)} onChange={() => toggle(users, setUsers, p.id)} className="h-4 w-4 accent-[#3446C8]" />
              <span className="flex-1 truncate text-slate-800">{p.name}</span>
              <span className="truncate text-xs text-slate-500">{p.dept}</span>
            </label>
          ))}
          {!shown.length && <p className="px-1.5 py-1 text-sm text-slate-500">No one matches.</p>}
        </div>
        {/* Keep picked people submitted even when filtered out of view */}
        {users.filter((id) => !shown.some((p) => p.id === id)).map((id) => <input key={id} type="hidden" name="user_ids" value={id} />)}
      </fieldset>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
        {preview ? (
          <>
            <p className="mb-2 text-sm font-medium text-slate-800">{preview.length} {preview.length === 1 ? "person" : "people"} will be invited</p>
            <ul className="scroll-thin max-h-48 space-y-0.5 overflow-y-auto text-sm">
              {preview.map((i) => (
                <li key={i.user_id} className="flex justify-between gap-3">
                  <span className="truncate text-slate-800">{i.full_name || i.email} <span className="text-slate-500">{i.email}</span></span>
                  <span className="shrink-0 text-xs text-slate-500">{i.via_department_id ? deptName.get(i.via_department_id) : "individual"}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="flex items-center gap-2 text-sm text-slate-600"><Users className="h-4 w-4" />Review the invitee list before sending.</p>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={review} disabled={pending || (!depts.length && !users.length)}>
          {pending ? "Checking…" : "Review invitees"}
        </Button>
        {preview && preview.length > 0 && <SubmitButton pendingText="Sending…">Send invites with Meet link</SubmitButton>}
      </div>
    </ActionForm>
  );
}
