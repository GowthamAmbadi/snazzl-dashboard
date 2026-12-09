import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { displayName, getViewer } from "@/lib/viewer";
import { COMPANY_KEY, COMPANY_LABEL, type Expense } from "@/lib/money";

/** CSV export for Finance and the Super Admin. Runs as the signed-in user (RLS applies). */
export async function GET(request: NextRequest) {
  const v = await getViewer();
  if (!v || !(v.isSuperAdmin || v.isFinance)) return new NextResponse("Not allowed", { status: 403 });
  const p = request.nextUrl.searchParams;
  const start = p.get("start") ?? "";
  const end = p.get("end") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return new NextResponse("Bad dates", { status: 400 });
  const supabase = await createClient();
  let q = supabase.from("expenses").select("*").gte("expense_date", start).lte("expense_date", end).order("expense_date");
  const dept = p.get("dept");
  if (dept === COMPANY_KEY) q = q.is("department_id", null);
  else if (dept) q = q.eq("department_id", dept);
  const [{ data }, { data: cats }, { data: profiles }, { data: projects }] = await Promise.all([
    q, supabase.from("expense_categories").select("id, name"), supabase.from("profiles").select("id, full_name, email"), supabase.from("projects").select("id, name"),
  ]);
  const cat = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const who = new Map((profiles ?? []).map((x) => [x.id, displayName(x as { full_name: string; email: string })]));
  const proj = new Map((projects ?? []).map((x) => [x.id, x.name]));
  const dname = new Map(v.departments.map((d) => [d.id, d.name]));
  const header = ["Date", "Department", "Project", "Category", "Paid to", "Amount (INR)", "Status", "Submitted by", "Approved/decided by", "Paid on", "Payment ref", "Note", "Rejection reason", "Past payment"];
  const lines = ((data ?? []) as Expense[]).map((e) => [
    e.expense_date, e.department_id ? dname.get(e.department_id) ?? "" : COMPANY_LABEL, e.project_id ? proj.get(e.project_id) ?? "" : "", cat.get(e.category_id) ?? "", e.payee,
    Number(e.amount).toFixed(2), e.status, who.get(e.submitted_by) ?? "", e.approver_id ? who.get(e.approver_id) ?? "" : "",
    e.paid_at ? e.paid_at.slice(0, 10) : "", e.payment_ref ?? "", e.note, e.rejection_reason ?? "", e.historical ? "yes" : "",
  ]);
  const csv = "﻿" + [header, ...lines].map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="snazzl-expenses-${start}-to-${end}.csv"`, "cache-control": "no-store" },
  });
}

/** Quotes a CSV cell and neutralises spreadsheet formulas (=, +, -, @). */
function cell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
