import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { KpiDefinition } from "@/components/kpis/definition";
import { ArchiveKpiButton, KpiForm, RecordValueForm } from "@/components/kpis/kpi-forms";
import { KpiTrendChart } from "@/components/kpis/kpi-trend-chart";
import { KpiStatusBadge } from "@/components/kpis/status-badge";
import { PERIOD_LABEL, SOURCE_LABEL, formatKpiValue, kpiStatus, periodLabel } from "@/lib/kpi";
import { loadKpis } from "@/lib/kpi-data";
import { loadLookups } from "@/lib/lookups";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";

export default async function KpiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await requireViewer();
  const supabase = await createClient();
  const { data: row } = await supabase.from("kpis").select("department_id").eq("id", id).maybeSingle();
  if (!row) notFound(); // also what Team Members get: RLS hides every KPI from them
  const [kpis, lk, { data: notes }] = await Promise.all([
    loadKpis(supabase, { departmentId: row.department_id, periods: 12, includeArchived: true }),
    loadLookups(supabase, v.departments),
    supabase.from("kpi_values").select("period_start, note, recorded_by, recorded_at").eq("kpi_id", id),
  ]);
  const k = kpis.find((x) => x.id === id);
  if (!k) notFound();
  const dept = v.departments.find((d) => d.id === k.department_id);
  const noteBy = new Map((notes ?? []).map((n) => [n.period_start as string, n]));
  const points = k.points.map((p) => ({ label: periodLabel(k.period, p.period_start), longLabel: periodLabel(k.period, p.period_start, true), actual: p.actual }));
  const withData = k.points.filter((p) => p.actual !== null);
  const best = withData.length ? (k.direction === "higher_better" ? Math.max(...withData.map((p) => p.actual!)) : Math.min(...withData.map((p) => p.actual!))) : null;

  return (
    <>
      <PageHeader
        breadcrumb={<Link href={`/kpis${dept ? `?dept=${dept.slug}` : ""}`} className="hover:text-slate-800">KPIs{dept ? ` · ${dept.name}` : ""}</Link>}
        title={<span className="flex flex-wrap items-center gap-2">{k.name}<KpiStatusBadge status={k.status} />{!k.active && <span className="text-sm font-normal text-slate-400">(archived)</span>}</span>}
        description={[k.scope === "person" && k.owner_id ? `Measures ${lk.peopleName[k.owner_id]}` : k.owner_id ? `Owner: ${lk.peopleName[k.owner_id]}` : "", PERIOD_LABEL[k.period], SOURCE_LABEL[k.source]].filter(Boolean).join(" · ")}
        actions={<ArchiveKpiButton id={k.id} active={k.active} />}
      />

      <Card className="mb-6"><CardBody><KpiDefinition kpi={k} /></CardBody></Card>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={k.latest ? `Actual · ${periodLabel(k.period, k.latest.period_start, true)}` : "Actual"} value={formatKpiValue(k.latest?.actual, k.unit)} />
        <StatCard label="Target" value={formatKpiValue(k.target, k.unit)} hint={k.direction === "higher_better" ? "Higher is better" : "Lower is better"} />
        <StatCard label={k.direction === "higher_better" ? "Best period" : "Lowest period"} value={formatKpiValue(best, k.unit)} />
        <StatCard label="Periods with data" value={`${withData.length} of ${k.points.length}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title={`${k.name}, last ${k.points.length} periods`} description="Hover a period to read its value. The table below lists the same numbers." />
            <CardBody><KpiTrendChart points={points} target={k.target} unit={k.unit} /></CardBody>
            <div className="scroll-thin overflow-x-auto border-t border-slate-100">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="px-5 py-2 font-medium">Period</th><th className="px-3 py-2 text-right font-medium">Actual</th><th className="px-3 py-2 font-medium">Status</th><th className="px-5 py-2 font-medium">Note</th></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {[...k.points].reverse().map((p) => (
                    <tr key={p.period_start}>
                      <td className="px-5 py-2 text-slate-700">{periodLabel(k.period, p.period_start, true)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatKpiValue(p.actual, k.unit)}</td>
                      <td className="px-3 py-2"><KpiStatusBadge status={kpiStatus(p.actual, k.target, k.direction)} /></td>
                      <td className="px-5 py-2 text-slate-500">{noteBy.get(p.period_start)?.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
        <div className="space-y-6">
          {k.source === "manual" ? (
            <Card>
              <CardHeader title="Record an actual" />
              <CardBody><RecordValueForm kpiId={k.id} periods={k.points.map((p) => ({ value: p.period_start, label: periodLabel(k.period, p.period_start, true), current: p.actual }))} /></CardBody>
            </Card>
          ) : (
            <Card><CardBody><p className="text-sm text-slate-600">This KPI is calculated automatically from tasks, so there is nothing to enter.</p></CardBody></Card>
          )}
          <Disclosure className="rounded-xl border border-slate-200 bg-white" summary="Edit KPI">
            <div className="border-t border-slate-100 px-5 py-4">
              <KpiForm kpi={k} departments={[{ id: k.department_id, name: dept?.name ?? "" }]} peopleByDept={lk.peopleByDept} />
            </div>
          </Disclosure>
        </div>
      </div>
    </>
  );
}
