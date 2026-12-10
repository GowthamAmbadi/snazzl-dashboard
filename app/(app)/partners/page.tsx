import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { SlideOver } from "@/components/ui/slide-over";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PartnerStatusBadge } from "@/components/br/badges";
import { CredentialForm, PasswordReveal } from "@/components/br/forms";
import { PARTNER_STATUS, safeLink, type Credential } from "@/lib/br";
import { canManagePartnerAccess } from "@/lib/br-data";
import { formatDateTime } from "@/lib/format";
import { getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Partner access" };

/**
 * Partner logins for onboarded brands. Technology heads and Super Admins only (the database
 * refuses everyone else). Passwords are encrypted, revealed one at a time, and every view and
 * change is logged.
 */
export default async function PartnersPage() {
  const v = await requireViewer();
  if (!canManagePartnerAccess(v)) redirect("/my-day");
  const supabase = await createClient();
  const [{ data }, { data: brands }, { data: log }, people] = await Promise.all([
    supabase.from("partner_credentials").select("id, brand_id, contact_name, email, phone, map_link, status, has_password"),
    supabase.from("brands").select("id, name"),
    supabase.from("credential_access_log").select("*").order("at", { ascending: false }).limit(30),
    getPeople(supabase),
  ]);
  const name = new Map((brands ?? []).map((b) => [b.id, b.name as string]));
  const rows = ((data ?? []) as Credential[]).sort((a, b) =>
    PARTNER_STATUS.findIndex((s) => s.value === a.status) - PARTNER_STATUS.findIndex((s) => s.value === b.status) || (name.get(a.brand_id) ?? "").localeCompare(name.get(b.brand_id) ?? ""));

  return (
    <>
      <PageHeader title="Partner access" description="Logins for onboarded partners. Passwords are encrypted and hidden: reveal one at a time; every view and change is logged. Only Technology heads and Super Admins see this page." />
      <div className="mb-4 flex flex-wrap gap-3 text-xs text-slate-600">
        {PARTNER_STATUS.map((s) => <span key={s.value} className="inline-flex items-center gap-1.5"><PartnerStatusBadge status={s.value} />{s.hint}</span>)}
      </div>
      <Card className="mb-6 overflow-hidden">
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((c) => {
              const map = safeLink(c.map_link);
              return (
                <li key={c.id} className="px-5 py-3">
                  <div className="grid gap-2 text-sm md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] md:items-center">
                    <span className="font-medium text-slate-900">{name.get(c.brand_id)}</span>
                    <span className="text-slate-600">{c.contact_name || <span className="text-slate-400">No contact</span>}</span>
                    <span className="truncate text-slate-600">{c.email || <span className="text-slate-400">No email</span>}</span>
                    <span className="text-slate-600">{c.phone}{map && <a href={map} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs text-accent-700 hover:underline">Map</a>}</span>
                    <span><PasswordReveal id={c.id} hasPassword={c.has_password} /></span>
                    <PartnerStatusBadge status={c.status} />
                  </div>
                  <div className="mt-1.5"><SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="text-[13px] font-medium text-accent-700 hover:underline" title={`Edit ${name.get(c.brand_id) ?? "partner"}`} description="Every field is required.">
                    <CredentialForm c={c} />
                  </SlideOver></div>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={KeyRound} title="No partners yet" description="A partner appears here when Business Relations onboards a brand." />}
      </Card>
      <Card>
        <CardHeader title="Password access log" description="Every view and change, newest first." />
        {(log ?? []).length ? (
          <ul className="divide-y divide-slate-50 text-sm">
            {(log ?? []).map((l) => (
              <li key={l.id} className="flex flex-wrap gap-x-3 px-5 py-2">
                <span className="w-32 text-xs text-slate-400">{formatDateTime(l.at)}</span>
                <span className="flex-1 text-slate-700">{l.action === "view" ? "Viewed" : l.action === "set" ? "Changed" : "Imported"} the password for <span className="font-medium">{l.brand_name}</span></span>
                <span className="text-xs text-slate-500">{l.user_id ? displayName(people.byId.get(l.user_id)) : "Excel import"}</span>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 py-4 text-sm text-slate-500">No password activity yet.</p>}
      </Card>
    </>
  );
}
