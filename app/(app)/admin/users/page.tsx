import { Users } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { BulkInviteForm, InviteForm } from "@/components/admin/invite-forms";
import { PersonRow } from "@/components/admin/person-row";
import { RevokeInviteButton } from "./revoke-invite";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { getMembers, getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import type { Invitation } from "@/lib/types";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "People & access" };

export default async function UsersPage() {
  const v = await requireSuperAdmin();
  const supabase = await createClient();
  const [people, members, { data: roles }, { data: invites }, { data: settings }] = await Promise.all([
    getPeople(supabase), getMembers(supabase),
    supabase.from("user_roles").select("user_id, role"),
    supabase.from("invitations").select("*").is("accepted_at", null).order("created_at", { ascending: false }),
    supabase.from("app_settings").select("company_domain").maybeSingle(),
  ]);
  const depts = v.departments.map((d) => ({ id: d.id, name: d.name }));
  const domain = (settings?.company_domain as string | null) ?? null;
  const finance = new Set((roles ?? []).filter((r) => r.role === "finance").map((r) => r.user_id));

  return (
    <>
      <PageHeader title="People & access" description={<>Invite people, place them in a department, and choose heads. Invited people sign in with Google at <span className="font-medium text-slate-700">{env.siteUrl}</span>.</>} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title={`People (${people.list.length})`} />
            {people.list.length ? (
              <ul className="divide-y divide-slate-100">
                {people.list.map((p) => {
                  return (
                    <PersonRow key={p.id} isSelf={p.id === v.id} departments={depts} person={{
                      id: p.id, name: displayName(p), email: p.email, avatar: p.avatar_url,
                      memberships: members.filter((x) => x.user_id === p.id).map((x) => ({ id: x.department_id, head: x.is_head })), finance: finance.has(p.id),
                      superAdmin: p.is_super_admin, active: p.active,
                    }} />
                  );
                })}
              </ul>
            ) : <EmptyState icon={Users} title="No one has signed in yet" />}
          </Card>

          <Card>
            <CardHeader title="Invite several people" description="Type them in like a spreadsheet. Enter adds a row." />
            <CardBody><BulkInviteForm departments={depts} domain={domain} /></CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Invite a person" description={domain ? `Only @${domain} addresses can sign in.` : "Set your company domain in Department settings."} />
            <CardBody><InviteForm departments={depts} domain={domain} /></CardBody>
          </Card>
          <Card>
            <CardHeader title={`Waiting to sign in (${invites?.length ?? 0})`} />
            {(invites as Invitation[] | null)?.length ? (
              <ul className="divide-y divide-slate-50">
                {(invites as Invitation[]).map((i) => (
                  <li key={i.id} className="flex items-center gap-2 px-5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-800">{i.full_name || i.email}</p>
                      <p className="truncate text-xs text-slate-500">
                        {[i.full_name ? i.email : null,
                          ...[...new Set([...(i.department_ids ?? []), ...(i.department_id ? [i.department_id] : [])])].map((id) => {
                            const name = v.departments.find((d) => d.id === id)?.name;
                            return name && ((i.head_department_ids ?? []).includes(id) || (id === i.department_id && i.is_head)) ? `${name} (head)` : name;
                          }),
                          i.roles.includes("finance") ? "Finance" : null, i.make_super_admin ? "Super Admin" : null, `invited ${formatDate(i.created_at.slice(0, 10))}`]
                          .filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <RevokeInviteButton id={i.id} />
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 py-4 text-sm text-slate-500">No pending invitations.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
