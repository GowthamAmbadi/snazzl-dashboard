"use client";
import { X } from "lucide-react";
import { revokeInvite } from "@/app/(app)/admin/actions";
import { ActionForm } from "@/components/ui/action-form";

export function RevokeInviteButton({ id }: { id: string }) {
  return (
    <ActionForm action={revokeInvite}>
      <input type="hidden" name="id" value={id} />
      <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600" aria-label="Withdraw invitation" title="Withdraw invitation">
        <X className="h-4 w-4" />
      </button>
    </ActionForm>
  );
}
