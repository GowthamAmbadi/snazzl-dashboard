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
import { formatINR, todayIST, weekStart } from "@/lib/format";
import type { Kpi } from "@/lib/kpi";

export const metadata = { title: "Business Relations" };

const isOnboarded = (s: string) => s === "onboarded" || s === "catalogue_uploaded";

/**
 * The BR dashboard. The head and Super Admins see the whole department and what each team
 * member did; a team member sees the same dashboard with only their own work (the database
 * returns only their brands, catalogues and activity).
 */
export default async function BrOverviewPage() {
  const { v, dept, isManager, supabase, listMembers, team } = await brContext();
  const today = todayIST();
  const monday = weekStart(today);
  const [{ data: brandRows }, { data: catalogues }, { data: claims }, { data: events }, { data: kpis }, { data: metrics }] = await Promise.all([
    supabase.from("brands").select("id, list_id, stage, next_follow_up").limit(5000),
    supabase.rpc("catalogue_rows"),
    isManager
      ? supabase.from("expenses").select("amount, status").eq("department_id", dept.id).in("status", ["submitted", "approved"])
      : supabase.from("expenses").select("amount, status").eq("submitted_by", v.id).in("status", ["submitted", "approved"]),
    supabase.from("brand_events").select("user_id, kind, occurred_on").gte("occurred_on", monday),
    supabase.from("kpis").select("*").eq("department_id", dept.id).eq("active", true),
    supabase.from("target_metrics").select("label, description, default_target, source").eq("department_id", dept.id).eq("active", true),
  ]);
  const brands = (brandRows ?? []) as Pick<Brand, "id" | "list_id" | "stage" | "next_follow_up">[];
  const cats = (catalogues ?? []) as { brand_id: string; catalogue_done: boolean; app_integration: boolean }[];
  const ev = (events ?? []) as { user_id: string; kind: string; occurred_on: string }[];
  const due = (b: { next_follow_up: string | null }) => !!b.next_follow_up && b.next_follow_up <= today;
  const pipeline = STAGES.map((s) => ({ name: s.label, amount: brands.filter((b) => b.stage === s.value).length }));
  const pending = claims ?? [];

  // Per person: brands on the lists they own, and this week's activity.
  const people = (isManager ? team : team.filter((t) => t.id === v.id)).filter((t) => !t.isHead || listMembers.some((m) => m.user_id === t.id));
  const perPerson = people.map((t) => {
    const lists = new Set(listMembers.filter((m) => m.user_id === t.id).map((m) => m.list_id));
    const mine = brands.filter((b) => lists.has(b.list_id));
    const mineIds = new Set(mine.map((b) => b.id));
    const evs = ev.filter((e) => e.user_id === t.id);
    return {
      ...t, leads: mine.length, onboarded: mine.filter((b) => isOnboarded(b.stage)).length, due: mine.filter(due).length,
      catalogues: cats.filter((c) => mineIds.has(c.brand_id) && c.catalogue_done).length,
      contacted: evs.filter((e) => e.kind === "contacted").length, followups: evs.filter((e) => e.kind === "followup").length,
    };
  });

  return (
    <>
      <PageHeader title="Business Relations"
        description={isManager ? "The whole department: every lead, and what each team member did." : "Your leads, brands and catalogues."}
        actions={<LinkButton href="/br/brands" size="lg">Add lead</LinkButton>} />
      <BrTabs active="/br" manager={isManager} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label={isManager ? "Brands onboarded" : "My onboarded brands"} value={brands.filter((b) => isOnboarded(b.stage)).length} tone="success" href="/br/onboarded" />
        <StatCard label={isManager ? "Leads" : "My leads"} value={brands.length} hint={isManager ? "All team members" : "Brands you own"} href="/br/brands" />
        <StatCard label="Catalogues done" value={`${cats.filter((c) => c.catalogue_done).length} / ${cats.length}`} hint={`${cats.filter((c) => c.app_integration).length} with app integration`} href="/br/catalogues" />
        <StatCard label="Follow-ups due" value={brands.filter(due).length} href="/br/brands?due=1" tone={brands.some(due) ? "danger" : "default"} />
        <StatCard label={isManager ? "Pending claims" : "My pending claims"} value={pending.length} hint={formatINR(pending.reduce((s, c) => s + Number(c.amount), 0))} href={isManager ? "/br/expenses" : "/claims"} />
      </div>

      {perPerson.length > 0 && (
        <Card className="mb-6 overflow-hidden">
          <CardHeader title={isManager ? "Team" : "Me"} description="Leads and brands owned · contacts and follow-ups logged this week (from Monday)" />
          <div className="scroll-thin overflow-x-auto px-5 pb-4">
            <table className="data-table w-full min-w-[720px]">
              <thead><tr><th>Person</th><th>Leads</th><th>Onboarded</th><th>Catalogues done</th><th>Follow-ups due</th><th>Contacted this week</th><th>Follow-ups this week</th></tr></thead>
              <tbody>
                {perPerson.map((p) => (
                  <tr key={p.id}>
                    <td>{isManager ? <Link href={`/br/brands?person=${p.id}`} className="font-medium text-accent-700 hover:underline">{p.name}</Link> : <span className="font-medium">{p.name}</span>}{p.isHead && <span className="ml-1.5 text-xs text-slate-400">Head</span>}</td>
                    <td className="tabular-nums">{p.leads}</td>
                    <td className="tabular-nums">{p.onboarded}</td>
                    <td className="tabular-nums">{p.catalogues}</td>
                    <td className={`tabular-nums ${p.due ? "font-medium text-red-600" : ""}`}>{p.due}</td>
                    <td className="tabular-nums">{p.contacted}</td>
                    <td className="tabular-nums">{p.followups}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Lead pipeline" description={isManager ? "All brands by stage" : "Your brands by stage"} />
          <CardBody><CategoryChart rows={pipeline} /></CardBody>
        </Card>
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
      </div>
    </>
  );
}
