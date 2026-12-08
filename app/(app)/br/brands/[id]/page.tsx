import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CatalogueBadge, PartnerStatusBadge, StageBadge } from "@/components/br/badges";
import { BrandForm, StageForm } from "@/components/br/forms";
import { stageInfo, type Brand, type BrandStage } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDateTime } from "@/lib/format";
import { displayName } from "@/lib/viewer";

export default async function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { isManager, supabase, lists, people } = await brContext();
  const { data } = await supabase.from("brands").select("*").eq("id", id).maybeSingle();
  if (!data) notFound(); // RLS: brands on other people's lists simply don't exist for you
  const b = data as Brand;
  const [{ data: history }, { data: ob }, { data: cr }] = await Promise.all([
    supabase.from("brand_stage_history").select("*").eq("brand_id", id).order("changed_at", { ascending: false }),
    supabase.from("onboarded_brands").select("catalogue_status, commission_pct, category").eq("brand_id", id).maybeSingle(),
    supabase.from("partner_credentials").select("status").eq("brand_id", id).maybeSingle(),
  ]);
  const listName = lists.find((l) => l.id === b.list_id)?.name;

  return (
    <>
      <PageHeader breadcrumb={<Link href="/br/brands" className="hover:text-slate-800">{isManager ? "Brand acquisition" : "My brands"}</Link>}
        title={<span className="flex flex-wrap items-center gap-2">{b.name}<StageBadge stage={b.stage} /></span>}
        description={[listName ? `List: ${listName}` : "", b.poc ? `POC: ${b.poc}` : "", b.location].filter(Boolean).join(" · ")} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Details" description="Partners on this list see the same record." />
            <CardBody><BrandForm brand={b} lists={lists} canMove={isManager} /></CardBody>
          </Card>
          <Card>
            <CardHeader title="Stage history" description="Every change, with who made it and why. It can't be edited or deleted." />
            {(history ?? []).length ? (
              <ol className="divide-y divide-slate-50">
                {(history ?? []).map((h) => (
                  <li key={h.id} className="px-5 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {h.old_stage && <><StageBadge stage={h.old_stage as BrandStage} /><span className="text-slate-400">→</span></>}
                      <StageBadge stage={h.new_stage as BrandStage} />
                      <span className="ml-auto text-xs text-slate-500">{formatDateTime(h.changed_at)} · {h.changed_by ? displayName(people.byId.get(h.changed_by)) : "Excel import"}</span>
                    </div>
                    <p className="mt-1 text-slate-700">{h.remark}</p>
                  </li>
                ))}
              </ol>
            ) : <p className="px-5 py-4 text-sm text-slate-500">No stage changes yet.</p>}
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Change stage" description={`Now: ${stageInfo(b.stage).label}`} />
            <CardBody><StageForm brandId={b.id} current={b.stage} /></CardBody>
          </Card>
          {(ob || cr) && (
            <Card>
              <CardHeader title="Onboarding" />
              <CardBody className="space-y-2 text-sm">
                {ob && <p className="flex items-center justify-between">Catalogue <CatalogueBadge status={ob.catalogue_status} /></p>}
                {ob && <p className="flex items-center justify-between">Commission <span>{ob.commission_pct === null ? "Not set" : `${ob.commission_pct}%`}</span></p>}
                {cr && <p className="flex items-center justify-between">Partner <PartnerStatusBadge status={cr.status} /></p>}
                <p className="flex gap-3 pt-1 text-xs"><Link href="/br/onboarded" className="text-accent-700 hover:underline">Onboarded brands</Link><Link href="/br/credentials" className="text-accent-700 hover:underline">Partner credentials</Link></p>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
