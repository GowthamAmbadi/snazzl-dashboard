import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SlideOver } from "@/components/ui/slide-over";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CatalogueBadge } from "@/components/br/badges";
import { AddOnboardedForm, OnboardedForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { MouUpload } from "@/components/br/mou-upload";
import { CATEGORIES, safeLink, type Onboarded } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDate, todayIST } from "@/lib/format";
import { displayName } from "@/lib/viewer";

export const metadata = { title: "Onboarded brands" };

export default async function OnboardedPage() {
  const { v, isManager, supabase, team, ownerNames } = await brContext();
  const [{ data }, { data: brands }] = await Promise.all([
    supabase.from("onboarded_brands").select("*").order("onboarded_on", { ascending: false }),
    supabase.from("brands").select("id, name, list_id"),
  ]);
  const rows = (data ?? []) as Onboarded[];
  const brand = new Map((brands ?? []).map((b) => [b.id as string, b as { id: string; name: string; list_id: string }]));
  const today = todayIST();
  const me = { id: v.id, name: displayName(v.profile) };
  const canAdd = isManager || team.some((t) => t.id === v.id);
  return (
    <>
      <PageHeader title="Business Relations" description={isManager ? "Onboarded brands · every team member." : "Onboarded brands · yours."}
        actions={canAdd ? (
          <SlideOver label="Add onboarded brand" size="lg" title="Add an onboarded brand" description="It also appears in Brand acquisition (stage Onboarded) and in Catalogues.">
            <AddOnboardedForm team={team.map((t) => ({ id: t.id, name: t.name }))} me={me} canPickOwner={isManager} today={today} />
          </SlideOver>
        ) : undefined} />
      <BrTabs active="/br/onboarded" manager={isManager} />
      <Card className="overflow-hidden">
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((o) => {
              const map = safeLink(o.map_link);
              const b = brand.get(o.brand_id);
              return (
                <li key={o.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <Link href={`/br/brands/${o.brand_id}`} className="min-w-40 font-medium text-slate-900 hover:text-accent-700">{b?.name}</Link>
                    {isManager && b && <span className="text-xs text-slate-500">{ownerNames(b.list_id)}</span>}
                    <span className="text-slate-600">{CATEGORIES.find((c) => c.value === o.category)?.label ?? <span className="text-slate-400">No category</span>}</span>
                    <span className="text-slate-600">{o.contact}</span>
                    <span className="text-slate-600">{o.area}</span>
                    {map && <a href={map} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">Map</a>}
                    <span className="text-slate-500">{formatDate(o.onboarded_on)}</span>
                    <span className="text-slate-600">{o.agreement}</span>
                    <span className={o.commission_pct === null ? "text-amber-700" : "tabular-nums text-slate-700"}>{o.commission_pct === null ? "Commission missing" : `${o.commission_pct}%`}</span>
                    <span className="ml-auto flex items-center gap-1.5">
                      <CatalogueBadge status={o.catalogue_status} />
                      <Badge tone={o.app_integration ? "green" : "slate"}>App: {o.app_integration ? "Yes" : "No"}</Badge>
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-slate-600">
                    {o.owner_name || o.owner_phone || o.owner_email ? (
                      <>
                        <span className="text-slate-500">Brand owner:</span> <span className="font-medium text-slate-800">{o.owner_name}</span>
                        {o.owner_phone && <> · <a href={`tel:${o.owner_phone.replace(/[^+\d]/g, "")}`} className="hover:text-accent-700">{o.owner_phone}</a></>}
                        {o.owner_email && <> · <a href={`mailto:${o.owner_email}`} className="hover:text-accent-700">{o.owner_email}</a></>}
                      </>
                    ) : <span className="text-amber-700">Owner details missing: add them with Edit</span>}
                  </p>
                  <div className="mt-1.5"><MouUpload brandId={o.brand_id} name={o.mou_path ? o.mou_name || "MOU" : null} compact /></div>
                  <div className="mt-1.5"><SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-accent-700 hover:underline" title={`Edit ${b?.name ?? "onboarded brand"}`} description="Every field is required.">
                    <OnboardedForm o={o} today={today} />
                  </SlideOver></div>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={BadgeCheck} title="No onboarded brands yet" description="Add one with the button above, or use Move to onboarded on a lead in Brand acquisition." />}
      </Card>
    </>
  );
}
