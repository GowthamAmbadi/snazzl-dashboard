import Link from "next/link";
import { redirect } from "next/navigation";
import { Gauge } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { SlideOver } from "@/components/ui/slide-over";
import { StatCard } from "@/components/ui/stat-card";
import { KpiDefinition } from "@/components/kpis/definition";
import { KpiForm } from "@/components/kpis/kpi-forms";
import { Sparkline } from "@/components/kpis/sparkline";
import { KpiStatusBadge } from "@/components/kpis/status-badge";
import { formatKpiValue, periodLabel, PERIOD_LABEL } from "@/lib/kpi";
import { loadKpis } from "@/lib/kpi-data";
import { loadLookups } from "@/lib/lookups";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";

export const metadata = { title: "KPIs" };

export default async function KpisPage({ searchParams }: { searchParams: Promise<{ dept?: string }> }) {
  const sp = await searchParams;
  const v = await requireViewer();
  const scope = v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id));
  if (!scope.length) redirect("/my-day");
  const dept = scope.find((d) => d.slug === sp.dept);
  const supabase = await createClient();
  const [kpis, lk] = await Promise.all([loadKpis(supabase, { departmentId: dept?.id }), loadLookups(supabase, v.departments)]);
  const onTarget = kpis.filter((k) => k.status === "on_track").length;
  const behind = kpis.filter((k) => k.status === "off_track" || k.status === "at_risk").length;
  const deptOpts = (dept ? [dept] : scope).map((d) => ({ id: d.id, name: d.name }));
  const month = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date());

  return (
    <>
      <PageHeader title="KPI tracker" description={`${month} · Every KPI shows its definition. On target at or better than target; at risk within 20%.`}
        actions={<>
          <LinkButton href={`/kpis/targets${dept ? `?dept=${dept.slug}` : ""}`} variant="secondary" size="lg">Weekly targets</LinkButton>
          <SlideOver label="Add KPI" size="lg" title="Add a KPI" description="A KPI needs a written definition: what is counted, the formula and the period.">
            <KpiForm departments={deptOpts} peopleByDept={lk.peopleByDept} />
          </SlideOver>
        </>} />

      {scope.length > 1 && (
        <PillTabs className="mb-5" active={dept ? `/kpis?dept=${dept.slug}` : "/kpis"}
          tabs={[{ href: "/kpis", label: "All departments" }, ...scope.map((d) => ({ href: `/kpis?dept=${d.slug}`, label: d.name }))]} />
      )}

      <div className="mb-[18px] grid grid-cols-1 gap-[18px] sm:grid-cols-3">
        <StatCard label="Total KPIs" value={kpis.length} hint={dept ? dept.name : "All departments"} />
        <StatCard label="On target" value={onTarget} hint={kpis.length ? `${Math.round((onTarget / kpis.length) * 100)}%` : "–"} tone={onTarget ? "success" : "default"} />
        <StatCard label="Behind" value={behind} hint={behind ? "Need action" : "Nothing behind"} tone={behind ? "danger" : "default"} />
      </div>

      <Card>
        <CardHeader title={`KPIs: ${dept ? dept.name : "All departments"}`} />
        {kpis.length ? (
          <div className="scroll-thin overflow-x-auto px-5 pb-4">
            <table className="data-table w-full min-w-[860px]">
              <thead><tr>{!dept && <th>Department</th>}<th>KPI</th><th>Target</th><th>Actual</th><th>Trend</th><th>Status</th></tr></thead>
              <tbody>
                {kpis.map((k) => (
                  <tr key={k.id} className="align-top">
                    {!dept && <td className="whitespace-nowrap">{lk.deptName[k.department_id]}</td>}
                    <td className="max-w-[26rem]">
                      <Link href={`/kpis/${k.id}`} className="font-medium hover:text-accent-700">{k.name}</Link>
                      {k.scope === "person" && k.owner_id && <span className="text-slate-500"> · {lk.peopleName[k.owner_id]}</span>}
                      <span className="text-xs text-slate-500"> · {PERIOD_LABEL[k.period]}</span>
                      <KpiDefinition kpi={k} compact />
                    </td>
                    <td className="whitespace-nowrap tabular-nums">{formatKpiValue(k.target, k.unit)}</td>
                    <td className="whitespace-nowrap tabular-nums">{formatKpiValue(k.latest?.actual, k.unit)}
                      {k.latest && <span className="block text-xs text-slate-500">{periodLabel(k.period, k.latest.period_start, true)}</span>}</td>
                    <td><Sparkline values={k.points.map((p) => p.actual)} width={88} height={26} label={`${k.name} trend: ${k.points.map((p) => `${periodLabel(k.period, p.period_start)} ${p.actual ?? "no data"}`).join(", ")}`} /></td>
                    <td><KpiStatusBadge status={k.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Gauge} title="No KPIs yet" description="Add one with the button above. Every KPI needs a written definition: what is counted, the formula and the period." />
        )}
      </Card>
    </>
  );
}
