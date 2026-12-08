import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { isSpent, monthEnd, type Budget, type Expense } from "@/lib/money";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** Budgets and expenses for one month, as the viewer may see them (RLS hides salaries from heads). */
export async function loadMonth(supabase: Supa, month: string) {
  const [{ data: budgets }, { data: expenses }] = await Promise.all([
    supabase.from("budgets").select("*").eq("month", month),
    supabase.from("expenses").select("*").gte("expense_date", month).lte("expense_date", monthEnd(month)),
  ]);
  const b = ((budgets ?? []) as Budget[]).map((x) => ({ ...x, amount: Number(x.amount) }));
  const e = ((expenses ?? []) as Expense[]).map((x) => ({ ...x, amount: Number(x.amount) }));
  return { budgets: b, expenses: e };
}

export function deptSummary(departmentId: string, budgets: Budget[], expenses: Expense[]) {
  const planned = budgets.find((b) => b.department_id === departmentId && !b.project_id)?.amount ?? 0;
  const mine = expenses.filter((e) => e.department_id === departmentId);
  const spent = mine.filter(isSpent).reduce((s, e) => s + e.amount, 0);
  const pending = mine.filter((e) => e.status === "submitted").reduce((s, e) => s + e.amount, 0);
  return { planned: Number(planned), spent, pending, remaining: Number(planned) - spent };
}
