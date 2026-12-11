"use client";
import { useState } from "react";
import { cancelLeave, decideLeave, removeHoliday } from "@/app/(app)/leave/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

export function CancelLeaveButton({ id, label = "Cancel request" }: { id: string; label?: string }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <Button type="button" size="sm" variant="ghost" onClick={() => setSure(true)}>{label}</Button>;
  return (
    <ActionForm action={cancelLeave} className="flex items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="danger" pendingText="…">Yes, cancel it</SubmitButton>
      <Button type="button" size="sm" variant="ghost" onClick={() => setSure(false)}>Keep</Button>
    </ActionForm>
  );
}

export function LeaveDecideButtons({ id }: { id: string }) {
  const [rejecting, setRejecting] = useState(false);
  if (rejecting) {
    return (
      <ActionForm action={decideLeave} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="rejected" />
        <Input name="note" required maxLength={500} placeholder="Reason for rejecting" className="h-8 w-52" aria-label="Reason for rejecting" autoFocus />
        <SubmitButton size="sm" variant="danger" pendingText="…">Reject</SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
      </ActionForm>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <ActionForm action={decideLeave}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="approved" />
        <SubmitButton size="sm" pendingText="…">Approve</SubmitButton>
      </ActionForm>
      <Button type="button" size="sm" variant="secondary" onClick={() => setRejecting(true)}>Reject</Button>
    </div>
  );
}

export function RemoveHolidayButton({ day }: { day: string }) {
  return (
    <ActionForm action={removeHoliday}>
      <input type="hidden" name="day" value={day} />
      <SubmitButton size="sm" variant="ghost" pendingText="…">Remove</SubmitButton>
    </ActionForm>
  );
}
