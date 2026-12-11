import Link from "next/link";
import { Store } from "lucide-react";
import { Card } from "@/components/ui/card";
import { SlideOver } from "@/components/ui/slide-over";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StageBadge } from "@/components/br/badges";
import { BrandForm, MoveToOnboardedForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { STAGES, isOnboardedStage, type Brand } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDate, todayIST } from "@/lib/format";
import { displayName } from "@/lib/viewer";

export const metadata = { title: "Brand acquisition" };

export default async function BrandsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { v, isManager, supabase, listMembers, team, ownerNames } = await brContext();
  let q = supabase.from("brands").select("*").order("next_follow_up", { ascending: true, nullsFirst: false }).order("name").limit(3000);
  // Open leads only, unless a stage is chosen: onboarded brands live in Onboarded brands.
  if (sp.stage) q = q.eq("stage", sp.stage);
  else q = q.not("stage", "in", "(onboarded,catalogue_uploaded)");
  if (sp.q) q = q.ilike("name", `%${sp.q.replace(/[%_]/g, "")}%`);
  const today = todayIST();
  if (sp.due === "1") q = q.lte("next_follow_up", today);
  // Head's "filter by person": brands that person owns.
  let personLists: string[] | null = null;
  if (sp.person) {
    personLists = listMembers.filter((m) => m.user_id === sp.person).map((m) => m.list_id);
    q = q.in("list_id", personLists.length ? personLists : ["00000000-0000-0000-0000-000000000000"]);
  }
  const [{ data }, { count: onboardedCount }] = await Promise.all([
    q, supabase.from("brands").select("id", { count: "exact", head: true }).in("stage", ["onboarded", "catalogue_uploaded"]),
  ]);
  const brands = (data ?? []) as Brand[];
  const me = { id: v.id, name: displayName(v.profile) };
  const teamOpts = team.map((t) => ({ id: t.id, name: t.name }));
  const inTeam = team.some((t) => t.id === v.id);
  // Owner of each brand, for the head's Edit form (the person on the brand's list).
  const ownerId = (listId: string) => { const m = listMembers.filter((x) => x.list_id === listId); return m.length === 1 ? m[0].user_id : undefined; };
  const filtered = Boolean(sp.stage || sp.q || sp.due || sp.person);

  return (
    <>
      <PageHeader title="Business Relations"
        description={isManager ? "Brand acquisition · every team member's leads. Filter by person to see someone's brands." : "Brand acquisition · your leads."}
        actions={isManager || inTeam ? (
          <SlideOver label="Add lead" size="lg" title="Add a lead" description="It starts at Not set; change the stage (with a remark) on its page.">
            <BrandForm team={teamOpts} me={me} canPickOwner={isManager} today={today} />
          </SlideOver>
        ) : undefined} />
      <BrTabs active="/br/brands" manager={isManager} />

      <form action="/br/brands" className="mb-4 flex flex-wrap gap-2">
        <input key={sp.q ?? ""} name="q" defaultValue={sp.q ?? ""} placeholder="Search brand" aria-label="Search brand" className="h-8 w-44 rounded-lg border border-slate-200 bg-white px-2.5 text-sm" />
        {isManager && (
          <select key={`p${sp.person ?? ""}`} name="person" defaultValue={sp.person ?? ""} aria-label="Person" className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm">
            <option value="">Everyone</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <select key={`s${sp.stage ?? ""}`} name="stage" defaultValue={sp.stage ?? ""} aria-label="Stage" className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm">
          <option value="">Any stage</option>{STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <label className="inline-flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" name="due" value="1" defaultChecked={sp.due === "1"} className="accent-[#3446C8]" />Follow-up due</label>
        <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Filter</button>
        {filtered && <Link href="/br/brands" className="self-center text-xs text-accent-700 hover:underline">Clear</Link>}
      </form>


      <Card className="overflow-hidden">
        {brands.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[1280px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-4 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium">Stage</th><th className="px-3 py-2 font-medium">Remarks</th>
                <th className="px-3 py-2 font-medium">Lead</th><th className="px-3 py-2 font-medium">Phone</th><th className="px-3 py-2 font-medium">Lead status</th>
                <th className="px-3 py-2 font-medium">Last contacted</th><th className="px-3 py-2 font-medium">Next follow-up</th><th className="px-3 py-2 font-medium">Snazzl. POC</th>
                <th className="px-3 py-2 font-medium">Location</th>{isManager && <th className="px-3 py-2 font-medium">Owner</th>}<th className="px-4 py-2 font-medium" />
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {brands.map((b) => (
                  <tr key={b.id} className="align-top hover:bg-slate-50">
                    <td className="px-4 py-2.5"><Link href={`/br/brands/${b.id}`} className="font-medium text-slate-900 hover:text-accent-700">{b.name}</Link></td>
                    <td className="px-3 py-2.5"><StageBadge stage={b.stage} /></td>
                    <td className="max-w-56 px-3 py-2.5 text-slate-600"><span className="line-clamp-2">{b.remarks}</span></td>
                    <td className="px-3 py-2.5 text-slate-700">{b.lead_name}{b.lead_role && <span className="block text-xs text-slate-500">{b.lead_role}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">{b.phone && <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`} className="hover:text-accent-700">{b.phone}</a>}</td>
                    <td className="max-w-48 px-3 py-2.5 text-slate-600"><span className="line-clamp-2">{b.lead_status}</span></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{formatDate(b.last_contacted)}</td>
                    <td className={`whitespace-nowrap px-3 py-2.5 ${b.next_follow_up && b.next_follow_up <= today ? "font-medium text-red-600" : "text-slate-600"}`}>{formatDate(b.next_follow_up)}</td>
                    <td className="px-3 py-2.5 text-slate-600">{b.poc}</td>
                    <td className="px-3 py-2.5 text-slate-600">{b.location}</td>
                    {isManager && <td className="px-3 py-2.5 text-xs text-slate-600">{ownerNames(b.list_id)}</td>}
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-3 whitespace-nowrap">
                        {!isOnboardedStage(b.stage) && b.stage !== "denied_partnership" && (
                          <SlideOver label="Move to onboarded" size="lg" triggerClassName="rounded-md bg-accent-50 px-2 py-1 text-[13px] font-medium text-accent-700 hover:bg-accent-100"
                            title={`Move ${b.name} to onboarded`} description="Fill in the onboarding details. The brand moves to Onboarded brands and Catalogues.">
                            <MoveToOnboardedForm brand={b} today={today} />
                          </SlideOver>
                        )}
                        <SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-accent-700 hover:underline" title={`Edit ${b.name}`} description="Every field is required. Change the stage on the brand's page.">
                          <BrandForm brand={b} team={teamOpts} me={me} canPickOwner={isManager} ownerId={ownerId(b.list_id)} today={today} />
                        </SlideOver>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Store} title={filtered ? "No brands match" : "No brands yet"}
            description={filtered ? "Try clearing the filters." : onboardedCount ? "Every lead has been onboarded. Add a new one with the button above." : "Add your first lead with the button above."} />
        )}
      </Card>
      <p className="mt-2 text-xs text-slate-400">
        {brands.length} {sp.stage ? "brand" : "open lead"}{brands.length === 1 ? "" : "s"}
        {!sp.stage && !!onboardedCount && <> · {onboardedCount} onboarded, in <Link href="/br/onboarded" className="text-accent-700 hover:underline">Onboarded brands</Link></>}
      </p>
    </>
  );
}
