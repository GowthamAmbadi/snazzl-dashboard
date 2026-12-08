"use client";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/actions";
import { buttonClass } from "./button";
import { cn } from "./cn";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

const PendingContext = createContext(false);

/**
 * A form bound to a server action that shows pending state, errors and success messages.
 * Submits without React's automatic form reset, so typed values survive errors and
 * controlled fields (like a status select) keep what the user chose. Use `resetOnSuccess`
 * to clear the form after a successful save.
 */
export function ActionForm({
  action, children, className, resetOnSuccess, onSuccess, id,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  onSuccess?: () => void;
  id?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  // Run the success handling exactly once per server response. The callback is read from a
  // ref, so a parent passing a new inline function on every render can't retrigger it (which
  // looped: onSuccess -> parent setState -> new onSuccess -> effect -> onSuccess ...).
  const onSuccessRef = useRef(onSuccess);
  const handled = useRef<ActionState>(null);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  });
  useEffect(() => {
    if (!state?.ok || handled.current === state) return;
    handled.current = state;
    if (resetOnSuccess) ref.current?.reset();
    onSuccessRef.current?.();
  }, [state, resetOnSuccess]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <PendingContext.Provider value={pending}>
      <form ref={ref} onSubmit={onSubmit} className={className} id={id}>
        {children}
        {state?.error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
        )}
        {state?.ok && state.message && (
          <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.message}</p>
        )}
      </form>
    </PendingContext.Provider>
  );
}

export function SubmitButton({
  children, pendingText, variant = "primary", size = "md", className,
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  className?: string;
}) {
  const fromForm = useFormStatus().pending;
  const fromActionForm = useContext(PendingContext);
  const pending = fromForm || fromActionForm;
  return (
    <button type="submit" disabled={pending} className={cn(buttonClass(variant, size), className)}>
      {pending ? pendingText ?? "Saving…" : children}
    </button>
  );
}
