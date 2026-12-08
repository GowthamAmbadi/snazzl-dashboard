"use client";
import { X } from "lucide-react";
import { addProjectMember, removeProjectMember } from "@/app/(app)/departments/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Select } from "@/components/ui/field";

export function MemberControls({
  projectId, userId, mode, options = [],
}: { projectId: string; userId?: string; mode: "add" | "remove"; options?: { id: string; name: string }[] }) {
  if (mode === "remove") {
    return (
      <ActionForm action={removeProjectMember}>
        <input type="hidden" name="project_id" value={projectId} />
        <input type="hidden" name="user_id" value={userId} />
        <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Remove from project"><X className="h-3.5 w-3.5" /></button>
      </ActionForm>
    );
  }
  return (
    <ActionForm action={addProjectMember} className="flex gap-2 pt-2">
      <input type="hidden" name="project_id" value={projectId} />
      <Select name="user_id" required defaultValue="" aria-label="Add person">
        <option value="" disabled>Add person…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </Select>
      <SubmitButton size="sm" variant="secondary" pendingText="…">Add</SubmitButton>
    </ActionForm>
  );
}
