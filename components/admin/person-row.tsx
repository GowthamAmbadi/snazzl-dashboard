"use client";
import { useState } from "react";
import { updatePersonAccess } from "@/app/(app)/admin/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Label } from "@/components/ui/field";
import { DepartmentPicker, type Membership } from "./department-picker";

export interface PersonView {
  id: string; name: string; email: string; avatar: string | null;
  memberships: Membership[]; finance: boolean; superAdmin: boolean; active: boolean;
}

export function PersonRow({ person, departments, isSelf }: { person: PersonView; departments: { id: string; name: string }[]; isSelf: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={person.name} url={person.avatar} />
        <div className="min-w-0 flex-1">
          <p className={`truncate text-sm font-medium ${person.active ? "text-slate-900" : "text-slate-400 line-through"}`}>{person.name}{isSelf && <span className="font-normal text-slate-400"> (you)</span>}</p>
          <p className="truncate text-xs text-slate-500">{person.email}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {person.memberships.map((m) => {
            const name = departments.find((d) => d.id === m.id)?.name;
            return name ? <Badge key={m.id} tone={m.head ? "accent" : undefined}>{name}{m.head ? " · Head" : ""}</Badge> : null;
          })}
          {person.finance && <Badge tone="green">Finance</Badge>}
          {person.superAdmin && <Badge tone="violet">Super Admin</Badge>}
          {!person.active && <Badge tone="red">Deactivated</Badge>}
        </div>
        <button onClick={() => setEditing((e) => !e)} className="text-sm text-accent-700 hover:underline">{editing ? "Close" : "Edit"}</button>
      </div>
      {editing && (
        <ActionForm action={updatePersonAccess} className="mt-3 rounded-lg bg-slate-50 p-4">
          <input type="hidden" name="user_id" value={person.id} />
          <Label>Departments</Label>
          <div className="max-w-md"><DepartmentPicker departments={departments} initial={person.memberships} /></div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Checkbox name="finance" defaultChecked={person.finance} label="Finance role" />
            <Checkbox name="super_admin" defaultChecked={person.superAdmin} label="Super Admin" />
            <Checkbox name="active" defaultChecked={person.active} label="Active" />
            <SubmitButton size="sm">Save</SubmitButton>
          </div>
          <p className="mt-2 text-xs text-slate-500">Deactivated people can no longer sign in or see data.</p>
        </ActionForm>
      )}
    </li>
  );
}
