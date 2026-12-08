"use client";
import { closePeriod, reopenPeriod, saveCategory } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Checkbox, Input } from "@/components/ui/field";

export function ClosePeriodButton({ kind, start, label }: { kind: "week" | "month"; start: string; label: string }) {
  return (
    <ActionForm action={closePeriod}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="start" value={start} />
      <SubmitButton size="sm" variant="secondary" pendingText="Closing…">Close {label}</SubmitButton>
    </ActionForm>
  );
}

export function ReopenPeriodButton({ id }: { id: string }) {
  return (
    <ActionForm action={reopenPeriod}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="ghost" pendingText="…">Reopen</SubmitButton>
    </ActionForm>
  );
}

export function CategoryRow({ cat }: { cat: { id: string; name: string; active: boolean; is_salary: boolean } }) {
  return (
    <ActionForm action={saveCategory} className="flex items-center gap-2">
      <input type="hidden" name="id" value={cat.id} />
      <Input name="name" defaultValue={cat.name} className="h-8 flex-1" aria-label="Category name" />
      <Checkbox name="active" defaultChecked={cat.active} label="Active" />
      <SubmitButton size="sm" variant="ghost">Save</SubmitButton>
    </ActionForm>
  );
}

export function NewCategoryForm() {
  return (
    <ActionForm action={saveCategory} resetOnSuccess className="flex flex-wrap items-center gap-2">
      <Input name="name" placeholder="New category" className="h-8 flex-1" aria-label="New category name" required />
      <Checkbox name="is_salary" label="Salary (restricted)" />
      <SubmitButton size="sm" variant="secondary">Add</SubmitButton>
    </ActionForm>
  );
}
