"use client";
import { useState } from "react";
import { decideExpense, markPaid, withdrawClaim } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

export function DecideButtons({ id }: { id: string }) {
  const [rejecting, setRejecting] = useState(false);
  if (rejecting) {
    return (
      <ActionForm action={decideExpense} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="rejected" />
        <Input name="reason" required placeholder="Reason for rejecting" className="h-8 w-48" aria-label="Reason for rejecting" autoFocus />
        <SubmitButton size="sm" variant="danger" pendingText="…">Reject</SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
      </ActionForm>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <ActionForm action={decideExpense}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="approved" />
        <SubmitButton size="sm" pendingText="…">Approve</SubmitButton>
      </ActionForm>
      <Button type="button" size="sm" variant="secondary" onClick={() => setRejecting(true)}>Reject</Button>
    </div>
  );
}

export function MarkPaidButton({ id }: { id: string }) {
  return (
    <ActionForm action={markPaid} className="flex items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <Input name="payment_ref" placeholder="UTR / ref (optional)" className="h-8 w-36" aria-label="Payment reference" />
      <SubmitButton size="sm" pendingText="…">Mark paid</SubmitButton>
    </ActionForm>
  );
}

export function WithdrawButton({ id }: { id: string }) {
  return (
    <ActionForm action={withdrawClaim}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="ghost" pendingText="…">Withdraw</SubmitButton>
    </ActionForm>
  );
}
