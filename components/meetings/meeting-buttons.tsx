"use client";
import { useTransition } from "react";
import { cancelMeeting, disconnectGoogle } from "@/app/(app)/meetings/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";

export function CancelMeetingButton({ id }: { id: string }) {
  return (
    <ActionForm action={cancelMeeting}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost" size="sm" pendingText="Cancelling…">Cancel</SubmitButton>
    </ActionForm>
  );
}

export function DisconnectGoogleButton() {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(async () => { await disconnectGoogle(); })}
      className="text-sm text-slate-500 hover:text-red-600">{pending ? "Disconnecting…" : "Disconnect"}</button>
  );
}
