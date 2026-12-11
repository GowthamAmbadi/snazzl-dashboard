import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SlideOver } from "@/components/ui/slide-over";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CatalogueBadge } from "@/components/br/badges";
import { AddOnboardedForm, DeleteBrandForm, OnboardedForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { MouUpload } from "@/components/br/mou-upload";
import { CATEGORIES, safeLink, type Onboarded } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDate, todayIST } from "@/lib/format";
import { displayName } from "@/lib/viewer";

export const metadata = { title: "Onboarded brands" };

const sel = "h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm";

export default async function OnboardedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { v, isManager, supabase, team, ownerNames, listMembers } = await brContext();
  const [{ data }, { data: brands }] = await Promise.all([
    supabase.from("onboarded_brands").select("*").order("onboarded_on", { ascending: false }),
    supabase.from("brands").select("id, name, list_id"),
  ]);
  const all = (data ?? []) as Onboarded[];
  const brand = new Map((brands ?? []).map((b) => [b.id as string, b as { id: string; name: string; list_id: string }]));
  // Filters (a few hundred rows at most, so they run here).
  const q = (sp.q ?? "").trim().toLowerCase();
  const personLists = sp.person ? new Set(listMembers.filter((m) => m.user_id === sp.person).map((m) => m.list_id)) : null;
  const ownerMissing = (o: Onboarded) => !o.owner_name || !o.owner_phone || !o.owner_email;
  const rows = all.filter((o) => {
    const b = brand.get(o.brand_id);
    if (q && !(b?.name ?? "").toLowerCase().includes(q)) return false;
    if (personLists && !(b && personLists.has(b.list_id))) return false;
    if (sp.category && o.category !== sp.category) return false;
    if (sp.catalogue === "done" && o.catalogue_status !== "done") return false;
    if (sp.catalogue === "pending" && o.catalogue_status === "done") return false;
    if (sp.app === "yes" && !o.app_integration) return false;
    if (sp.app === "no" && o.app_integration) return false;
    if (sp.mou === "yes" && !o.mou_path) return false;
    if (sp.mou === "no" && o.mou_path) return false;
    if (sp.missing === "1" && !ownerMissing(o)) return false;
    return true;
  });
  const filtered = Boolean(q || sp.person || sp.category || sp.catalogue || sp.app || sp.mou || sp.missing);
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

      <form action="/br/onboarded" className="mb-4 flex flex-wrap items-center gap-2">
        <input key={sp.q ?? ""} name="q" defaultValue={sp.q ?? ""} placeholder="Search brand" aria-label="Search brand" className="h-8 w-44 rounded-lg border border-slate-200 bg-white px-2.5 text-sm" />
        {isManager && (
          <select key={`p${sp.person ?? ""}`} name="person" defaultValue={sp.person ?? ""} aria-label="Owner (team member)" className={sel}>
            <option value="">Everyone</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <select key={`c${sp.category ?? ""}`} name="category" defaultValue={sp.category ?? ""} aria-label="Category" className={sel}>
          <option value="">Any category</option>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <select key={`k${sp.catalogue ?? ""}`} name="catalogue" defaultValue={sp.catalogue ?? ""} aria-label="Catalogue" className={sel}>
          <option value="">Catalogue: any</option><option value="done">Catalogue: Done</option><option value="pending">Catalogue: Not done</option>
        </select>
        <select key={`a${sp.app ?? ""}`} name="app" defaultValue={sp.app ?? ""} aria-label="App integration" className={sel}>
          <option value="">App: any</option><option value="yes">App: Yes</option><option value="no">App: No</option>
        </select>
        <select key={`m${sp.mou ?? ""}`} name="mou" defaultValue={sp.mou ?? ""} aria-label="MOU" className={sel}>
          <option value="">MOU: any</option><option value="yes">MOU uploaded</option><option value="no">MOU missing</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" name="missing" value="1" defaultChecked={sp.missing === "1"} className="accent-[#3446C8]" />Owner details missing</label>
        <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Filter</button>
        {filtered && <Link href="/br/onboarded" className="text-xs text-accent-700 hover:underline">Clear</Link>}
      </form>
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
                  <div className="mt-1.5 flex items-center gap-4">
                    <SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-accent-700 hover:underline" title={`Edit ${b?.name ?? "onboarded brand"}`} description="Every field is required.">
                      <OnboardedForm o={o} today={today} />
                    </SlideOver>
                    {isManager && b && (
                      <SlideOver label="Delete" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-slate-500 hover:text-red-600" title={`Delete ${b.name}?`} description="Business Relations head and Super Admins only.">
                        <DeleteBrandForm brandId={b.id} name={b.name} />
                      </SlideOver>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : filtered ? <EmptyState icon={BadgeCheck} title="No brands match" description="Try clearing the filters." />
          : <EmptyState icon={BadgeCheck} title="No onboarded brands yet" description="Add one with the button above, or use Move to onboarded on a lead in Brand acquisition." />}
      </Card>
      <p className="mt-2 text-xs text-slate-400">{filtered ? `${rows.length} of ${all.length}` : all.length} onboarded brand{all.length === 1 ? "" : "s"}</p>
    </>
  );
}
