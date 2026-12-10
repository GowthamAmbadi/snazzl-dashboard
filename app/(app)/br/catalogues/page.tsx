import { redirect } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CatalogueBadge, PartnerStatusBadge } from "@/components/br/badges";
import { CatalogueUpdatedButton } from "@/components/br/forms";
import type { CatalogueStatus, PartnerStatus } from "@/lib/br";
import { isBrManager } from "@/lib/br-data";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { requireViewer } from "@/lib/viewer";
import { BrTabs } from "@/components/br/tabs";

export const metadata = { title: "Catalogues" };

/** Operations: partners waiting for catalogue work. No credential details are available here. */
export default async function CataloguesPage() {
  const v = await requireViewer();
  const catalogueTeam = v.departments.some((d) => d.catalogue_team && v.memberships.some((m) => m.department_id === d.id));
  const manager = isBrManager(v); // Super Admin or a Business Relations head
  if (!catalogueTeam && !manager) redirect("/my-day");
  const supabase = await createClient();
  const { data } = await supabase.rpc("catalogue_queue");
  const rows = (data ?? []) as { credential_id: string; brand_name: string; contact: string | null; area: string | null; status: PartnerStatus; catalogue_status: CatalogueStatus | null; updated_at: string }[];
  return (
    <>
      <PageHeader title="Catalogues" description="Partners onboarded by Business Relations. When you have updated a partner's catalogue, mark it so BR can finish onboarding." />
      {/* BR head and Super Admin see the Business Relations tabs; the catalogue team their "My work" tabs. */}
      <BrTabs manager={manager} v={v} active="/br/catalogues" />
      <Card className="overflow-hidden">
        {rows.length ? (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
              <th className="px-5 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium">Contact</th><th className="px-3 py-2 font-medium">Area</th>
              <th className="px-3 py-2 font-medium">Catalogue</th><th className="px-3 py-2 font-medium">Status</th><th className="px-5 py-2 font-medium" />
            </tr></thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map((r) => (
                <tr key={r.credential_id}>
                  <td className="px-5 py-2.5 font-medium text-slate-900">{r.brand_name}</td>
                  <td className="px-3 py-2.5 text-slate-600">{r.contact}</td>
                  <td className="px-3 py-2.5 text-slate-600">{r.area}</td>
                  <td className="px-3 py-2.5">{r.catalogue_status && <CatalogueBadge status={r.catalogue_status} />}</td>
                  <td className="px-3 py-2.5"><PartnerStatusBadge status={r.status} /><span className="block text-xs text-slate-400">since {formatDate(r.updated_at.slice(0, 10))}</span></td>
                  <td className="px-5 py-2.5 text-right">{r.status === "details_needed" && <CatalogueUpdatedButton id={r.credential_id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <EmptyState icon={PackageCheck} title="Nothing waiting" description="Partners appear here once Business Relations onboards a brand." />}
      </Card>
    </>
  );
}
