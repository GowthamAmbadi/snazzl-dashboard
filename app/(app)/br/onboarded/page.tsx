import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { SlideOver } from "@/components/ui/slide-over";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CatalogueBadge } from "@/components/br/badges";
import { OnboardedForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { CATEGORIES, safeLink, type Onboarded } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Onboarded brands" };

export default async function OnboardedPage() {
  const { v, isManager, supabase } = await brContext();
  const [{ data }, { data: brands }] = await Promise.all([
    supabase.from("onboarded_brands").select("*").order("onboarded_on", { ascending: false }),
    supabase.from("brands").select("id, name"),
  ]);
  const rows = (data ?? []) as Onboarded[];
  const name = new Map((brands ?? []).map((b) => [b.id, b.name]));
  return (
    <>
      <PageHeader title={isManager ? "Business Relations" : "Onboarded"} description="Brands moved to Onboarded. Moving a lead to Onboarded creates its record here." />
      <BrTabs active="/br/onboarded" manager={isManager} v={v} />
      <Card className="overflow-hidden">
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((o) => {
              const map = safeLink(o.map_link);
              return (
                <li key={o.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <Link href={`/br/brands/${o.brand_id}`} className="min-w-40 font-medium text-slate-900 hover:text-accent-700">{name.get(o.brand_id)}</Link>
                    <span className="text-slate-600">{CATEGORIES.find((c) => c.value === o.category)?.label ?? <span className="text-slate-400">No category</span>}</span>
                    <span className="text-slate-600">{o.contact}</span>
                    <span className="text-slate-600">{o.area}</span>
                    {map && <a href={map} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-700 hover:underline">Map</a>}
                    <span className="text-slate-500">{formatDate(o.onboarded_on)}</span>
                    <span className="text-slate-600">{o.agreement}</span>
                    <span className={o.commission_pct === null ? "text-amber-700" : "tabular-nums text-slate-700"}>{o.commission_pct === null ? "Commission missing" : `${o.commission_pct}%`}</span>
                    <span className="ml-auto"><CatalogueBadge status={o.catalogue_status} /></span>
                  </div>
                  <div className="mt-1.5"><SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-accent-700 hover:underline" title="Edit onboarded brand">
                    <OnboardedForm o={o} />
                  </SlideOver></div>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={BadgeCheck} title="No onboarded brands yet" description="Change a brand's stage to Onboarded (with a remark) and it appears here." />}
      </Card>
    </>
  );
}
