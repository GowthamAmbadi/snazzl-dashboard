import { redirect } from "next/navigation";
import Link from "next/link";
import { PackageCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SlideOver } from "@/components/ui/slide-over";
import { AddOnboardedForm, CatalogueRowForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import { formatDate, todayIST } from "@/lib/format";
import { getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Catalogues" };

interface Row { brand_id: string; brand_name: string; list_id: string; catalogue_done: boolean; app_integration: boolean; onboarded_on: string; updated_at: string }

/**
 * One row per onboarded brand: Catalogue (Done / Not done) and App integration (Yes / No).
 * BR members see their own brands; the BR head, Super Admins and the Operations catalogue
 * team see all. BR people can add a brand here (it's created as onboarded).
 */
export default async function CataloguesPage() {
  const v = await requireViewer();
  const br = v.departments.find((d) => d.kind === "business_relations");
  const manager = v.isSuperAdmin || (!!br && v.headOf.includes(br.id));
  const brMember = !!br && v.memberships.some((m) => m.department_id === br.id);
  const catalogueTeam = v.departments.some((d) => d.catalogue_team && v.memberships.some((m) => m.department_id === d.id));
  if (!manager && !brMember && !catalogueTeam) redirect("/my-day");
  const supabase = await createClient();
  const [{ data }, { data: listMembers }, { data: brTeam }, people] = await Promise.all([
    supabase.rpc("catalogue_rows"),
    supabase.from("brand_list_members").select("list_id, user_id"),
    br ? supabase.from("department_members").select("user_id").eq("department_id", br.id) : Promise.resolve({ data: [] }),
    getPeople(supabase),
  ]);
  const rows = (data ?? []) as Row[];
  const lm = (listMembers ?? []) as { list_id: string; user_id: string }[];
  const owner = (listId: string) => lm.filter((m) => m.list_id === listId).map((m) => displayName(people.byId.get(m.user_id))).join(", ");
  const team = ((brTeam ?? []) as { user_id: string }[]).map((m) => people.byId.get(m.user_id)).filter((p) => p?.active)
    .map((p) => ({ id: p!.id, name: displayName(p) })).sort((a, b) => a.name.localeCompare(b.name));
  const today = todayIST();
  const isBr = manager || brMember;
  const done = rows.filter((r) => r.catalogue_done).length;

  return (
    <>
      <PageHeader title={isBr ? "Business Relations" : "Catalogues"}
        description={`Catalogues · ${done} of ${rows.length} done · ${rows.filter((r) => r.app_integration).length} with app integration`}
        actions={isBr && (manager || team.some((t) => t.id === v.id)) ? (
          <SlideOver label="Add" size="lg" title="Add an onboarded brand" description="Adds a catalogue row. The brand also appears in Brand acquisition (stage Onboarded) and Onboarded brands.">
            <AddOnboardedForm team={team} me={{ id: v.id, name: displayName(v.profile) }} canPickOwner={manager} today={today} />
          </SlideOver>
        ) : undefined} />
      {isBr ? <BrTabs manager={manager} active="/br/catalogues" /> : <MyWorkTabs v={v} active="/br/catalogues" />}
      <Card className="overflow-hidden">
        {rows.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2 font-medium">Brand</th>{(manager || catalogueTeam) && <th className="px-3 py-2 font-medium">Owner</th>}
                <th className="px-3 py-2 font-medium">Onboarded</th><th className="px-3 py-2 font-medium">Now</th>
                <th className="px-5 py-2 text-right font-medium">Catalogue · App integration</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {rows.map((r) => (
                  <tr key={r.brand_id}>
                    <td className="px-5 py-2.5 font-medium text-slate-900">{isBr ? <Link href={`/br/brands/${r.brand_id}`} className="hover:text-accent-700">{r.brand_name}</Link> : r.brand_name}</td>
                    {(manager || catalogueTeam) && <td className="px-3 py-2.5 text-xs text-slate-600">{owner(r.list_id)}</td>}
                    <td className="px-3 py-2.5 text-slate-600">{formatDate(r.onboarded_on)}</td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-wrap gap-1.5">
                        <Badge tone={r.catalogue_done ? "green" : "slate"}>{r.catalogue_done ? "Done" : "Not done"}</Badge>
                        <Badge tone={r.app_integration ? "green" : "slate"}>App: {r.app_integration ? "Yes" : "No"}</Badge>
                      </span>
                    </td>
                    <td className="px-5 py-2"><CatalogueRowForm brandId={r.brand_id} done={r.catalogue_done} app={r.app_integration} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={PackageCheck} title="No catalogues yet" description={isBr ? "Add a brand with the button above, or move a lead to Onboarded." : "Brands appear here once Business Relations onboards them."} />}
      </Card>
    </>
  );
}
