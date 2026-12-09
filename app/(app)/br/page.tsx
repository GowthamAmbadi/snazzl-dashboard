import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { LinkButton } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { KpiDefinition } from "@/components/kpis/definition";
import { CategoryChart } from "@/components/money/charts";
import { BrTabs } from "@/components/br/tabs";
import { STAGES, type Brand } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatINR, todayIST } from "@/lib/format";
import type { Kpi } from "@/lib/kpi";

export const metadata = { title: "Business Relations" };

export default async function BrOverviewPage() {
  const { dept, supabase, lists } = await brContext({ managersOnly: true });
  const [{ data: brandRows }, { data: onboarded }, { data: claims }, { data: kpis }, { data: metrics }] = await Promise.all([
    supabase.from("brands").select("id, list_id, stage, next_follow_up").limit(5000),
    supabase.from("onboarded_brands").select("catalogue_status"),
    supabase.from("expenses").select("amount, status").eq("department_id", dept.id).in("status", ["submitted", "approved"]),
    supabase.from("kpis").select("*").eq("department_id", dept.id).eq("active", true),
    supabase.from("target_metrics").select("label, description, default_target, source").eq("department_id", dept.id).eq("active", true),
  ]);
  const brands = (brandRows ?? []) as Pick<Brand, "id" | "list_id" | "stage" | "next_follow_up">[];
  const today = todayIST();
  const onboardedCount = brands.filter((b) => b.stage === "onboarded" || b.stage === "catalogue_uploaded").length;
  const pipeline = STAGES.map((s) => ({ name: s.label, amount: brands.filter((b) => b.stage === s.value).length }));
  const pending = claims ?? [];

  return (
    <>
      <PageHeader title="Business Relations" description="Department view · brand acquisition at a glance"
        actions={<><LinkButton href="/br/expenses" variant="secondary" size="lg">Expenses</LinkButton><LinkButton href="/br/brands" size="lg">Add lead</LinkButton></>} />
      <BrTabs active="/br" manager />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Brands onboarded" value={onboardedCount} tone="success" href="/br/onboarded" />
        <StatCard label="Leads" value={brands.length} hint="All brands on all lists" href="/br/brands" />
        <StatCard label="Catalogues done" value={(onboarded ?? []).filter((o) => o.catalogue_status === "done").length} />
        <StatCard label="Follow-ups due" value={brands.filter((b) => b.next_follow_up && b.next_follow_up <= today).length} href="/br/brands?due=1" tone={brands.some((b) => b.next_follow_up && b.next_follow_up <= today) ? "danger" : "default"} />
        <StatCard label="Pending claims" value={pending.length} hint={formatINR(pending.reduce((s, c) => s + Number(c.amount), 0))} href="/br/expenses" />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Lead pipeline" description="Brands by stage" />
          {/* Ranked bars, one hue; the counts are printed on every bar and listed in Brand acquisition. */}
          <CardBody><CategoryChart rows={pipeline} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Count by owner" description="Brands per list" />
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-50">
              {lists.map((l) => {
                const mine = brands.filter((b) => b.list_id === l.id);
                return (
                  <tr key={l.id}>
                    <td className="px-5 py-2.5"><Link href={`/br/brands?list=${l.id}`} className="text-slate-800 hover:text-accent-700">{l.name}</Link></td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{mine.length}</td>
                    <td className="px-5 py-2.5 text-right text-xs text-slate-500">{mine.filter((b) => b.stage === "onboarded" || b.stage === "catalogue_uploaded").length} onboarded</td>
                  </tr>
                );
              })}
              {!lists.length && <tr><td className="px-5 py-3 text-slate-500">No lists yet. Create them on the Team tab.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
      <Card>
        <CardHeader title="KPI definitions" description="What each number counts" action={<Link href="/kpis?dept=business-relations" className="text-xs text-accent-700 hover:underline">KPIs</Link>} />
        <CardBody className="space-y-4">
          {((kpis ?? []) as Kpi[]).map((k) => <div key={k.id}><p className="text-sm font-medium text-slate-900">{k.name}</p><KpiDefinition kpi={k} compact /></div>)}
          {(metrics ?? []).map((m) => (
            <div key={m.label}><p className="text-sm font-medium text-slate-900">{m.label} <span className="font-normal text-slate-500">· weekly target, default {m.default_target}</span></p>
              <p className="mt-0.5 text-xs text-slate-500">{m.description}</p></div>
          ))}
          {!kpis?.length && !metrics?.length && <p className="text-sm text-slate-500">No KPIs defined yet.</p>}
        </CardBody>
      </Card>
    </>
  );
}
