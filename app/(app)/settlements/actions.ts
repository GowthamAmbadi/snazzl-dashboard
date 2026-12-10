"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";
import { COMPANY_KEY, RECEIPT_MAX_BYTES, RECEIPT_TYPES } from "@/lib/money";

type Supa = Awaited<ReturnType<typeof createClient>>;
const refresh = () => revalidatePath("/", "layout");

const claimSchema = z.object({
  amount: z.coerce.number({ message: "Enter the amount" }).positive("Amount must be more than 0").max(99_999_999_999),
  expense_date: z.iso.date("Choose the date"),
  category_id: z.uuid("Choose a category"),
  department_id: z.uuid("Choose a department"),
  project_id: z.uuid().nullable(),
  payee: z.string().trim().min(1, "Who was paid?").max(200),
  note: z.string().max(2000),
});

function readClaim(form: FormData) {
  return claimSchema.safeParse({
    amount: str(form, "amount").replace(/,/g, ""),
    expense_date: str(form, "expense_date"),
    category_id: str(form, "category_id"),
    department_id: str(form, "department_id"),
    project_id: optStr(form, "project_id"),
    payee: str(form, "payee"),
    note: str(form, "note"),
  });
}

/** Uploads a receipt to private storage under <expense id>/ (Storage RLS checks access). */
async function attachReceipt(supabase: Supa, expenseId: string, file: File | null): Promise<string | null> {
  if (!file || file.size === 0) return null;
  if (file.size > RECEIPT_MAX_BYTES) return "The receipt is larger than 10 MB.";
  if (!RECEIPT_TYPES.includes(file.type)) return "Receipts must be a photo (JPG, PNG, WEBP, HEIC) or a PDF.";
  const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "receipt";
  const path = `${expenseId}/${Date.now()}-${safe}`;
  const up = await supabase.storage.from("receipts").upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) return `Receipt upload failed: ${up.error.message}`;
  const { error } = await supabase.from("expenses").update({ receipt_path: path }).eq("id", expenseId);
  if (error) return friendlyError(error);
  return null;
}

export async function submitClaim(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readClaim(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("expenses").insert(p.data).select("id").single();
  if (error) return { error: friendlyError(error) };
  const receiptError = await attachReceipt(supabase, data.id, form.get("receipt") as File | null);
  refresh();
  if (receiptError) return { ok: true, message: `Claim submitted, but: ${receiptError}` };
  return { ok: true, message: "Claim submitted for approval." };
}

export async function updateClaim(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readClaim(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const id = str(form, "id");
  const supabase = await createClient();
  const resubmit = form.get("resubmit") === "true";
  const { error, count } = await supabase.from("expenses")
    .update({ ...p.data, ...(resubmit ? { status: "submitted" } : {}) }, { count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You can't change this claim." };
  const receiptError = await attachReceipt(supabase, id, form.get("receipt") as File | null);
  refresh();
  if (receiptError) return { error: receiptError };
  return { ok: true, message: resubmit ? "Claim resubmitted." : "Claim updated." };
}

export async function withdrawClaim(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const id = str(form, "id");
  const { data: row } = await supabase.from("expenses").select("receipt_path").eq("id", id).maybeSingle();
  const { error, count } = await supabase.from("expenses").delete({ count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "This claim can't be withdrawn." };
  if (row?.receipt_path) await supabase.storage.from("receipts").remove([row.receipt_path]);
  refresh();
  return { ok: true, message: "Claim withdrawn." };
}

export async function decideExpense(_: ActionState, form: FormData): Promise<ActionState> {
  const decision = str(form, "decision");
  if (decision !== "approved" && decision !== "rejected") return { error: "Choose approve or reject." };
  const reason = str(form, "reason");
  if (decision === "rejected" && !reason) return { error: "Write a reason for rejecting." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("expenses")
    .update({ status: decision, ...(decision === "rejected" ? { rejection_reason: reason } : {}) }, { count: "exact" })
    .eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You can't decide on this expense." };
  refresh();
  return { ok: true, message: decision === "approved" ? "Approved." : "Rejected." };
}

export async function markPaid(_: ActionState, form: FormData): Promise<ActionState> {
  const ids = form.getAll("id").map(String).filter(Boolean);
  if (!ids.length) return { error: "Choose at least one expense." };
  const supabase = await createClient();
  const ref = str(form, "payment_ref");
  const { error, count } = await supabase.from("expenses")
    .update({ status: "paid", ...(ref ? { payment_ref: ref } : {}) }, { count: "exact" }).in("id", ids);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: `${count ?? 0} marked paid. (Snazzl. records the payment; it doesn't move money.)` };
}

/** Fast entry of past payments (Finance / Super Admin). Rows arrive as JSON. */
export async function enterPastPayments(_: ActionState, form: FormData): Promise<ActionState> {
  let raw: Record<string, string>[];
  try { raw = JSON.parse(str(form, "rows") || "[]"); } catch { return { error: "Could not read the rows." }; }
  raw = raw.filter((r) => (r.amount ?? "").trim() || (r.payee ?? "").trim());
  if (!raw.length) return { error: "Add at least one payment." };
  const rows = [];
  for (const [i, r] of raw.entries()) {
    // "Company-wide" (no department) is allowed here: only Finance and the Super Admin use this form.
    const companyWide = r.department_id === COMPANY_KEY;
    const p = claimSchema.safeParse({ ...r, amount: (r.amount ?? "").replace(/,/g, ""), project_id: companyWide ? null : r.project_id || null, note: r.note ?? "",
      department_id: companyWide ? "00000000-0000-4000-8000-000000000000" : r.department_id });
    if (!p.success) return { error: `Row ${i + 1}: ${p.error.issues[0]?.message}` };
    rows.push({ ...p.data, department_id: companyWide ? null : p.data.department_id, status: "paid" as const });
  }
  const supabase = await createClient();
  const { error } = await supabase.from("expenses").insert(rows);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: `${rows.length} past payment${rows.length === 1 ? "" : "s"} recorded.` };
}

export async function closePeriod(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_period", { p_kind: str(form, "kind"), p_start: str(form, "start") });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Period closed. Its records are now locked." };
}

export async function reopenPeriod(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_period", { p_id: str(form, "id") });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Period reopened." };
}

export async function saveCategory(_: ActionState, form: FormData): Promise<ActionState> {
  const name = str(form, "name");
  if (!name) return { error: "Enter a name" };
  const supabase = await createClient();
  const id = optStr(form, "id");
  const row = { name, active: id ? form.get("active") === "on" : true, ...(id ? {} : { is_salary: form.get("is_salary") === "on" }) };
  const { error } = id ? await supabase.from("expense_categories").update(row).eq("id", id) : await supabase.from("expense_categories").insert(row);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: id ? "Saved." : "Category added." };
}

// ---------- Budgets ----------
/** Saves a month's budgets grid (Super Admin). Rows: [{department_id, project_id, amount}] — blank amount removes. */
export async function saveBudgets(_: ActionState, form: FormData): Promise<ActionState> {
  const month = str(form, "month");
  if (!/^\d{4}-\d{2}-01$/.test(month)) return { error: "Choose a month." };
  let rows: { department_id: string | null; project_id: string | null; amount: string }[];
  try { rows = JSON.parse(str(form, "rows") || "[]"); } catch { return { error: "Could not read the budgets." }; }
  const supabase = await createClient();
  const { data: existing } = await supabase.from("budgets").select("id, department_id, project_id").eq("month", month);
  for (const r of rows) {
    const cur = (existing ?? []).find((b) => b.department_id === r.department_id && (b.project_id ?? null) === (r.project_id ?? null));
    const clean = String(r.amount ?? "").replace(/[, ]/g, "");
    if (clean === "") {
      if (cur) {
        const { error } = await supabase.from("budgets").delete().eq("id", cur.id);
        if (error) return { error: friendlyError(error) };
      }
      continue;
    }
    const amount = Number(clean);
    if (!Number.isFinite(amount) || amount < 0) return { error: "Budgets must be amounts of 0 or more." };
    const { error } = cur
      ? await supabase.from("budgets").update({ amount }).eq("id", cur.id)
      : await supabase.from("budgets").insert({ department_id: r.department_id, project_id: r.project_id, month, amount });
    if (error) return { error: friendlyError(error) };
  }
  refresh();
  return { ok: true, message: "Budgets saved." };
}

export async function copyBudgets(_: ActionState, form: FormData): Promise<ActionState> {
  const from = str(form, "from");
  const to = str(form, "to");
  const supabase = await createClient();
  const [{ data: src }, { data: dst }] = await Promise.all([
    supabase.from("budgets").select("department_id, project_id, amount").eq("month", from),
    supabase.from("budgets").select("department_id, project_id").eq("month", to),
  ]);
  const missing = (src ?? []).filter((s) => !(dst ?? []).some((d) => d.department_id === s.department_id && (d.project_id ?? null) === (s.project_id ?? null)));
  if (!missing.length) return { error: "Nothing to copy: last month has no budgets this month lacks." };
  const { error } = await supabase.from("budgets").insert(missing.map((m) => ({ ...m, month: to })));
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: `Copied ${missing.length} budget${missing.length === 1 ? "" : "s"} from last month.` };
}

// ---------- Reviews ----------
export async function saveReview(_: ActionState, form: FormData): Promise<ActionState> {
  const rating = Number(str(form, "rating"));
  if (!(rating >= 1 && rating <= 5)) return { error: "Choose a rating from 1 to 5." };
  const supabase = await createClient();
  const { error } = await supabase.from("performance_reviews").upsert({
    user_id: str(form, "user_id"), period_month: str(form, "period_month"), rating,
    strengths: str(form, "strengths"), improvements: str(form, "improvements"),
  }, { onConflict: "user_id,period_month" });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Review saved." };
}

// ---------- Super Admin: correct or delete any expense (paid ones included) ----------
export async function adminUpdateExpense(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  const companyWide = str(form, "department_id") === COMPANY_KEY;
  const p = claimSchema.safeParse({
    amount: str(form, "amount").replace(/,/g, ""),
    expense_date: str(form, "expense_date"),
    category_id: str(form, "category_id"),
    department_id: companyWide ? "00000000-0000-4000-8000-000000000000" : str(form, "department_id"),
    project_id: companyWide ? null : optStr(form, "project_id"),
    payee: str(form, "payee"),
    note: str(form, "note"),
  });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error, count } = await supabase.from("expenses")
    .update({ ...p.data, department_id: companyWide ? null : p.data.department_id }, { count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "Only a Super Admin can change this expense." };
  refresh();
  return { ok: true, message: "Expense updated." };
}

export async function adminDeleteExpense(_: ActionState, form: FormData): Promise<ActionState> {
  const id = str(form, "id");
  const supabase = await createClient();
  const { data: row } = await supabase.from("expenses").select("receipt_path").eq("id", id).maybeSingle();
  const { error, count } = await supabase.from("expenses").delete({ count: "exact" }).eq("id", id);
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "Only a Super Admin can delete this expense." };
  if (row?.receipt_path) await supabase.storage.from("receipts").remove([row.receipt_path]);
  refresh();
  return { ok: true, message: "Expense deleted." };
}
