// Money types and helpers (amounts in INR, dates in IST).
import { addDays, weekStart } from "@/lib/format";

export type ExpenseStatus = "submitted" | "approved" | "rejected" | "paid";

export interface Expense {
  id: string;
  amount: number;
  expense_date: string;
  category_id: string;
  /** null = a company-wide cost (rent, electricity…): visible to Finance and the Super Admin only. */
  department_id: string | null;
  project_id: string | null;
  payee: string;
  note: string;
  receipt_path: string | null;
  submitted_by: string;
  status: ExpenseStatus;
  approver_id: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  paid_by: string | null;
  paid_at: string | null;
  payment_ref: string | null;
  historical: boolean;
  created_at: string;
}

export interface Category { id: string; name: string; is_salary: boolean; active: boolean; sort_order: number }
export interface Budget { id: string; department_id: string | null; project_id: string | null; month: string; amount: number }
export interface Period { id: string; kind: "week" | "month"; start_date: string; end_date: string; closed_at: string; closed_by: string | null }

export const STATUS_LABEL: Record<ExpenseStatus, string> = {
  submitted: "Submitted", approved: "Approved", rejected: "Rejected", paid: "Paid",
};

/** Committed spend = approved or paid. */
export const isSpent = (e: Pick<Expense, "status">) => e.status === "approved" || e.status === "paid";

export function monthStart(date: string): string {
  return date.slice(0, 7) + "-01";
}
export function addMonths(month: string, n: number): string {
  const d = new Date(month + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
export function monthEnd(month: string): string {
  return addDays(addMonths(month, 1), -1);
}
const monthFmt = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthLabel = (month: string) => monthFmt.format(new Date(month + "T00:00:00Z"));

/** A settlement view range: a Monday-to-Sunday week or a calendar month. */
export function periodRange(kind: "week" | "month", anchor: string): { start: string; end: string } {
  if (kind === "week") {
    const s = weekStart(anchor);
    return { start: s, end: addDays(s, 6) };
  }
  const s = monthStart(anchor);
  return { start: s, end: monthEnd(s) };
}

export function sumBy<T>(rows: T[], key: (r: T) => string, val: (r: T) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + val(r));
  return m;
}

/** Budget usage level for alerts: 80% warning, 100% reached. */
export function usageLevel(spent: number, planned: number): "none" | "ok" | "warning" | "over" {
  if (!planned) return spent > 0 ? "over" : "none";
  const r = spent / planned;
  return r >= 1 ? "over" : r >= 0.8 ? "warning" : "ok";
}

export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

/** Company-wide costs have no department. In forms and URLs they use this key. */
export const COMPANY_KEY = "company";
export const COMPANY_LABEL = "Company-wide";
