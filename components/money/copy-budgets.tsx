"use client";
import { copyBudgets } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";

export function CopyBudgetsButton({ from, to }: { from: string; to: string }) {
  return (
    <ActionForm action={copyBudgets}>
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <SubmitButton size="sm" variant="ghost" pendingText="Copying…">Copy last month</SubmitButton>
    </ActionForm>
  );
}
