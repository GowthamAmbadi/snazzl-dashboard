"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError, optStr, str, type ActionState } from "@/lib/actions";

const kpiSchema = z.object({
  department_id: z.uuid("Choose a department"),
  scope: z.enum(["department", "person"]),
  owner_id: z.uuid().nullable(),
  name: z.string().min(1, "Give the KPI a name").max(120),
  unit: z.string().max(20).default(""),
  period: z.enum(["weekly", "monthly", "quarterly"]),
  target: z.coerce.number({ message: "Enter a target number" }).finite(),
  direction: z.enum(["higher_better", "lower_better"]),
  source: z.enum(["manual", "tasks_completed", "on_time_pct", "effort_delivered"]),
  what_is_counted: z.string().trim().min(1, "Write what is counted"),
  formula: z.string().trim().min(1, "Write the formula"),
  period_definition: z.string().trim().min(1, "Write the period"),
});

function readKpi(form: FormData) {
  return kpiSchema.safeParse({
    department_id: str(form, "department_id"),
    scope: str(form, "scope") || "department",
    owner_id: optStr(form, "owner_id"),
    name: str(form, "name"),
    unit: str(form, "unit"),
    period: str(form, "period") || "monthly",
    target: str(form, "target"),
    direction: str(form, "direction") || "higher_better",
    source: str(form, "source") || "manual",
    what_is_counted: str(form, "what_is_counted"),
    formula: str(form, "formula"),
    period_definition: str(form, "period_definition"),
  });
}

const refresh = () => revalidatePath("/", "layout");

export async function createKpi(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readKpi(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  if (p.data.scope === "person" && !p.data.owner_id) return { error: "Choose the person this KPI measures" };
  const supabase = await createClient();
  const { error } = await supabase.from("kpis").insert(p.data);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "KPI added." };
}

export async function updateKpi(_: ActionState, form: FormData): Promise<ActionState> {
  const p = readKpi(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error, count } = await supabase.from("kpis").update(p.data, { count: "exact" }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  if (!count) return { error: "You don't have permission to change this KPI." };
  refresh();
  return { ok: true, message: "Saved." };
}

export async function setKpiActive(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const active = str(form, "active") === "true";
  const { error } = await supabase.from("kpis").update({ active }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: active ? "KPI restored." : "KPI archived." };
}

export async function recordKpiValue(_: ActionState, form: FormData): Promise<ActionState> {
  const actual = Number(str(form, "actual"));
  if (!str(form, "actual") || !Number.isFinite(actual)) return { error: "Enter the actual value" };
  const supabase = await createClient();
  const { error } = await supabase.from("kpi_values").upsert(
    { kpi_id: str(form, "kpi_id"), period_start: str(form, "period_start"), actual, note: str(form, "note") },
    { onConflict: "kpi_id,period_start" });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Actual saved." };
}

// ---------- Weekly targets ----------
export async function createMetric(_: ActionState, form: FormData): Promise<ActionState> {
  const label = str(form, "label");
  if (!label) return { error: "Give the target a name" };
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "metric";
  const supabase = await createClient();
  const { error } = await supabase.from("target_metrics").insert({
    department_id: str(form, "department_id"), key, label,
    description: str(form, "description"),
    source: str(form, "source") || "manual",
    default_target: Math.max(0, Math.round(Number(str(form, "default_target")) || 0)),
  });
  if (error) return { error: error.code === "23505" ? "A target with that name already exists." : friendlyError(error) };
  refresh();
  return { ok: true, message: "Target added." };
}

export async function updateMetric(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("target_metrics").update({
    label: str(form, "label"),
    default_target: Math.max(0, Math.round(Number(str(form, "default_target")) || 0)),
    active: form.get("active") === "on",
  }).eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Saved." };
}

/** Saves the targets grid. Cells equal to the default are stored as "use default". */
export async function saveWeeklyTargets(_: ActionState, form: FormData): Promise<ActionState> {
  const week = str(form, "week_start");
  let cells: { user_id: string; metric_id: string; target: string; default_target: number }[];
  try { cells = JSON.parse(str(form, "cells") || "[]"); } catch { return { error: "Could not read the targets." }; }
  const supabase = await createClient();
  const upserts = [];
  const resets = [];
  for (const c of cells) {
    if (c.target === "" || c.target === null) { resets.push(c); continue; }
    const t = Math.round(Number(c.target));
    if (!Number.isFinite(t) || t < 0) return { error: "Targets must be whole numbers, 0 or more." };
    if (t === c.default_target) resets.push(c);
    else upserts.push({ user_id: c.user_id, metric_id: c.metric_id, week_start: week, target: t });
  }
  if (upserts.length) {
    const { error } = await supabase.from("weekly_targets").upsert(upserts, { onConflict: "user_id,metric_id,week_start" });
    if (error) return { error: friendlyError(error) };
  }
  for (const r of resets) {
    const { error } = await supabase.from("weekly_targets").delete()
      .eq("user_id", r.user_id).eq("metric_id", r.metric_id).eq("week_start", week);
    if (error) return { error: friendlyError(error) };
  }
  refresh();
  return { ok: true, message: "Targets saved." };
}

export async function logActivity(_: ActionState, form: FormData): Promise<ActionState> {
  const quantity = Math.round(Number(str(form, "quantity") || "1"));
  if (!Number.isFinite(quantity) || quantity < 1) return { error: "Enter how many (1 or more)" };
  const supabase = await createClient();
  const { error } = await supabase.from("activity_logs").insert({
    metric_id: str(form, "metric_id"), quantity, note: str(form, "note"),
    occurred_on: optStr(form, "occurred_on") ?? undefined,
  });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Logged." };
}

export async function deleteActivity(_: ActionState, form: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.from("activity_logs").delete().eq("id", str(form, "id"));
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}
