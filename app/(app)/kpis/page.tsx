import Link from "next/link";
import { redirect } from "next/navigation";
import { Gauge } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { KpiDefinition } from "@/components/kpis/definition";
import { KpiForm } from "@/components/kpis/kpi-forms";
import { Sparkline } from "@/components/kpis/sparkline";
import { KpiStatusBadge } from "@/components/kpis/status-badge";
import { PERIOD_LABEL, formatKpiValue, periodLabel } from "@/lib/kpi";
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

  const groups = (dept ? [dept] : scope).map((d) => ({ dept: d, items: kpis.filter((k) => k.department_id === d.id) }));
  const deptOpts = scope.map((d) => ({ id: d.id, name: d.name }));

  return (
    <>
      <PageHeader title="KPIs" description="Each KPI shows its written definition. Status: on track at or better than target, at risk within 20%, off track beyond."
        actions={<Link href="/kpis/targets" className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Weekly targets</Link>} />

      {scope.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-1.5">
          <Chip href="/kpis" active={!dept}>All departments</Chip>
          {scope.map((d) => <Chip key={d.id} href={`/kpis?dept=${d.slug}`} active={dept?.id === d.id}>{d.name}</Chip>)}
        </div>
      )}

      <Disclosure className="mb-6 rounded-xl border border-slate-200 bg-white" defaultOpen={!kpis.length}
        summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-accent-700" summary="+ New KPI">
        <div className="border-t border-slate-100 px-5 py-4">
          <KpiForm departments={dept ? [{ id: dept.id, name: dept.name }] : deptOpts} peopleByDept={lk.peopleByDept} />
        </div>
      </Disclosure>

      <div className="space-y-6">
        {groups.map(({ dept: d, items }) => (
          <Card key={d.id} className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-slate-900">{d.name}</h2>
              <span className="text-xs text-slate-500">{items.length} KPI{items.length === 1 ? "" : "s"}</span>
            </div>
            {items.length ? (
              <ul className="divide-y divide-slate-100">
                {items.map((k) => (
                  <li key={k.id}>
                    <Link href={`/kpis/${k.id}`} className="grid gap-3 px-5 py-4 hover:bg-slate-50 md:grid-cols-[minmax(0,1fr)_7rem_8rem_7rem_6.5rem] md:items-center">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">
                          {k.name}
                          {k.scope === "person" && k.owner_id && <span className="font-normal text-slate-500"> · {lk.peopleName[k.owner_id]}</span>}
                        </p>
                        <KpiDefinition kpi={k} compact />
                        {k.scope === "department" && k.owner_id && <p className="mt-1 text-xs text-slate-500">Owner: {lk.peopleName[k.owner_id]}</p>}
                      </div>
                      <div className="text-xs text-slate-500"><span className="md:hidden">Period: </span>{PERIOD_LABEL[k.period]}</div>
                      <div className="text-sm tabular-nums">
                        <span className="font-semibold text-slate-900">{formatKpiValue(k.latest?.actual, k.unit)}</span>
                        <span className="text-slate-400"> / {formatKpiValue(k.target, k.unit)}</span>
                        {k.latest && <p className="text-xs text-slate-400">{periodLabel(k.period, k.latest.period_start, true)}</p>}
                      </div>
                      <Sparkline values={k.points.map((p) => p.actual)} label={`${k.name} trend: ${k.points.map((p) => `${periodLabel(k.period, p.period_start)} ${p.actual ?? "no data"}`).join(", ")}`} />
                      <div><KpiStatusBadge status={k.status} /></div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Gauge} compact title="No KPIs yet" description="Add one above. Every KPI needs a written definition: what is counted, the formula and the period." />
            )}
          </Card>
        ))}
      </div>
    </>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn("rounded-full border px-3 py-1 text-xs",
      active ? "border-accent-200 bg-accent-50 font-medium text-accent-700" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}>{children}</Link>
  );
}
