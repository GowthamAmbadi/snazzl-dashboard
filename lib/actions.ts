// Shared shape for server action results shown by <ActionForm>.
export type ActionState = { ok?: boolean; error?: string; message?: string } | null;

/** Turns a Postgres/Supabase error into a sentence a person can act on. */
export function friendlyError(err: { message?: string; code?: string } | null | undefined): string {
  if (!err) return "Something went wrong. Please try again.";
  const msg = err.message ?? "";
  if (err.code === "42501" && /row-level security|permission denied/i.test(msg)) {
    return "You don't have permission to do that.";
  }
  if (/row-level security/i.test(msg)) return "You don't have permission to do that.";
  if (err.code === "23505") return "That already exists.";
  if (err.code === "23503") return "This is still in use, so it can't be removed.";
  if (err.code === "23514") return "Please check the values you entered.";
  return msg || "Something went wrong. Please try again.";
}

export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function optStr(form: FormData, key: string): string | null {
  const v = str(form, key);
  return v === "" ? null : v;
}
