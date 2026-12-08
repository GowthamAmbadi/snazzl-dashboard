import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { kpiStatus, latestPoint, type Kpi, type KpiPoint, type KpiStatus } from "@/lib/kpi";

type Supa = Awaited<ReturnType<typeof createClient>>;

export interface KpiWithSeries extends Kpi {
  points: KpiPoint[];
  latest?: KpiPoint;
  status: KpiStatus;
}

/** KPIs the viewer may see (RLS) with their last `periods` values and current status. */
export async function loadKpis(supabase: Supa, opts: { departmentId?: string; periods?: number; includeArchived?: boolean } = {}) {
  let q = supabase.from("kpis").select("*").order("name");
  if (opts.departmentId) q = q.eq("department_id", opts.departmentId);
  if (!opts.includeArchived) q = q.eq("active", true);
  const [{ data: kpis }, { data: series }] = await Promise.all([
    q,
    supabase.rpc("kpi_series", { p_department: opts.departmentId ?? null, p_periods: opts.periods ?? 8 }),
  ]);
  const byKpi = new Map<string, KpiPoint[]>();
  for (const r of (series ?? []) as { kpi_id: string; period_start: string; actual: string | null }[]) {
    const list = byKpi.get(r.kpi_id) ?? [];
    list.push({ period_start: r.period_start, actual: r.actual === null ? null : Number(r.actual) });
    byKpi.set(r.kpi_id, list);
  }
  return ((kpis ?? []) as Kpi[]).map((k): KpiWithSeries => {
    const points = byKpi.get(k.id) ?? [];
    const latest = latestPoint(points);
    return { ...k, target: Number(k.target), points, latest, status: kpiStatus(latest?.actual, Number(k.target), k.direction) };
  });
}
