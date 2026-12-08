"use client";
import { useState } from "react";
import { updatePersonAccess } from "@/app/(app)/admin/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Select } from "@/components/ui/field";

export interface PersonView {
  id: string; name: string; email: string; avatar: string | null;
  departmentId: string | null; isHead: boolean; finance: boolean; superAdmin: boolean; active: boolean;
}

export function PersonRow({ person, departments, isSelf }: { person: PersonView; departments: { id: string; name: string }[]; isSelf: boolean }) {
  const [editing, setEditing] = useState(false);
  const dept = departments.find((d) => d.id === person.departmentId);
  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={person.name} url={person.avatar} />
        <div className="min-w-0 flex-1">
          <p className={`truncate text-sm font-medium ${person.active ? "text-slate-900" : "text-slate-400 line-through"}`}>{person.name}{isSelf && <span className="font-normal text-slate-400"> (you)</span>}</p>
          <p className="truncate text-xs text-slate-500">{person.email}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {dept && <Badge>{dept.name}</Badge>}
          {person.isHead && <Badge tone="accent">Head</Badge>}
          {person.finance && <Badge tone="green">Finance</Badge>}
          {person.superAdmin && <Badge tone="violet">Super Admin</Badge>}
          {!person.active && <Badge tone="red">Deactivated</Badge>}
        </div>
        <button onClick={() => setEditing((e) => !e)} className="text-sm text-accent-700 hover:underline">{editing ? "Close" : "Edit"}</button>
      </div>
      {editing && (
        <ActionForm action={updatePersonAccess} className="mt-3 rounded-lg bg-slate-50 p-4">
          <input type="hidden" name="user_id" value={person.id} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Select name="department_id" defaultValue={person.departmentId ?? ""} className="w-56" aria-label="Department">
              <option value="">No department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
            <Checkbox name="is_head" defaultChecked={person.isHead} label="Head of this department" />
            <Checkbox name="finance" defaultChecked={person.finance} label="Finance role" />
            <Checkbox name="super_admin" defaultChecked={person.superAdmin} label="Super Admin" />
            <Checkbox name="active" defaultChecked={person.active} label="Active" />
            <SubmitButton size="sm">Save</SubmitButton>
          </div>
          <p className="mt-2 text-xs text-slate-500">Making someone head replaces the current head of that department. Deactivated people can no longer sign in or see data.</p>
        </ActionForm>
      )}
    </li>
  );
}
