import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CatalogueBadge, StageBadge } from "@/components/br/badges";
import { BrandForm, MoveBackForm, MoveToOnboardedForm, StageForm } from "@/components/br/forms";
import { SlideOver } from "@/components/ui/slide-over";
import { MouUpload } from "@/components/br/mou-upload";
import { isOnboardedStage, stageInfo, type Brand, type BrandStage } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDateTime, todayIST } from "@/lib/format";
import { displayName } from "@/lib/viewer";

export default async function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { v, isManager, supabase, listMembers, people, team, ownerNames } = await brContext();
  const { data } = await supabase.from("brands").select("*").eq("id", id).maybeSingle();
  if (!data) notFound(); // RLS: brands on other people's lists simply don't exist for you
  const b = data as Brand;
  const [{ data: history }, { data: ob }] = await Promise.all([
    supabase.from("brand_stage_history").select("*").eq("brand_id", id).order("changed_at", { ascending: false }),
    supabase.from("onboarded_brands").select("catalogue_status, commission_pct, category, app_integration, owner_name, owner_phone, owner_email, mou_path, mou_name").eq("brand_id", id).maybeSingle(),
  ]);
  const owner = ownerNames(b.list_id);
  const onList = listMembers.filter((m) => m.list_id === b.list_id);

  return (
    <>
      <PageHeader breadcrumb={<Link href="/br/brands" className="hover:text-slate-800">{isManager ? "Brand acquisition" : "My brands"}</Link>}
        title={<span className="flex flex-wrap items-center gap-2">{b.name}<StageBadge stage={b.stage} /></span>}
        description={[owner ? `Owner: ${owner}` : "", b.poc ? `POC: ${b.poc}` : "", b.location].filter(Boolean).join(" · ")} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Details" description="Every field is required." />
            <CardBody><BrandForm brand={b} team={team.map((t) => ({ id: t.id, name: t.name }))} me={{ id: v.id, name: displayName(v.profile) }}
              canPickOwner={isManager} ownerId={onList.length === 1 ? onList[0].user_id : undefined} today={todayIST()} /></CardBody>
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
          {!isOnboardedStage(b.stage) && b.stage !== "denied_partnership" && (
            <Card className="border-accent-200 bg-accent-50/40">
              <CardHeader title="Ready to onboard?" description="Add the onboarding details and it moves to Onboarded brands and Catalogues in one step." />
              <CardBody>
                <SlideOver label="Move to onboarded" size="lg" title={`Move ${b.name} to onboarded`} description="Fill in the onboarding details. The brand moves to Onboarded brands and Catalogues.">
                  <MoveToOnboardedForm brand={b} today={todayIST()} />
                </SlideOver>
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Change stage" description={`Now: ${stageInfo(b.stage).label}`} />
            <CardBody><StageForm brandId={b.id} current={b.stage} /></CardBody>
          </Card>
          {isOnboardedStage(b.stage) && isManager && (
            <Card>
              <CardHeader title="Moved here by mistake?" description="Business Relations head and Super Admins only." />
              <CardBody><MoveBackForm brandId={b.id} /></CardBody>
            </Card>
          )}
          {ob && (
            <Card>
              <CardHeader title="Onboarding" />
              <CardBody className="space-y-2 text-sm">
                <p className="flex items-center justify-between">Catalogue <CatalogueBadge status={ob.catalogue_status} /></p>
                <p className="flex items-center justify-between">App integration <span>{ob.app_integration ? "Yes" : "No"}</span></p>
                <p className="flex items-center justify-between">Commission <span>{ob.commission_pct === null ? "Not set" : `${ob.commission_pct}%`}</span></p>
                <div className="border-t border-slate-100 pt-2">
                  <p className="mb-1 text-xs text-slate-500">Signed MOU</p>
                  <MouUpload brandId={b.id} name={ob.mou_path ? ob.mou_name || "MOU" : null} compact />
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <p className="text-xs text-slate-500">Brand owner</p>
                  {ob.owner_name || ob.owner_phone || ob.owner_email ? (
                    <>
                      <p className="font-medium text-slate-900">{ob.owner_name}</p>
                      {ob.owner_phone && <a href={`tel:${ob.owner_phone.replace(/[^+\d]/g, "")}`} className="block text-slate-700 hover:text-accent-700">{ob.owner_phone}</a>}
                      {ob.owner_email && <a href={`mailto:${ob.owner_email}`} className="block break-all text-slate-700 hover:text-accent-700">{ob.owner_email}</a>}
                    </>
                  ) : <p className="text-amber-700">Not added yet: add it in Onboarded brands</p>}
                </div>
                <p className="flex gap-3 pt-1 text-xs"><Link href="/br/onboarded" className="text-accent-700 hover:underline">Onboarded brands</Link><Link href="/br/catalogues" className="text-accent-700 hover:underline">Catalogues</Link></p>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
