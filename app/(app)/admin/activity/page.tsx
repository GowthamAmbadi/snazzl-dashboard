import { Activity } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/lib/format";
import { getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Activity log" };

interface AuditRow { id: number; actor_id: string | null; action: string; table_name: string; row_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string }

const TABLES: Record<string, string> = {
  profiles: "Person", department_members: "Department membership", user_roles: "Role", departments: "Department", invitations: "Invitation",
};

function describe(r: AuditRow, name: (id: unknown) => string): string {
  const a = r.after ?? {}, b = r.before ?? {};
  switch (r.table_name) {
    case "department_members":
      if (r.action === "update" && a.is_head !== b.is_head) return `${name(a.user_id)} ${a.is_head ? "made head" : "no longer head"}`;
      return `${name((a.user_id ?? b.user_id))} ${r.action === "insert" ? "added to" : r.action === "delete" ? "removed from" : "updated in"} a department`;
    case "user_roles":
      return `${String(a.role ?? b.role)} role ${r.action === "insert" ? "given to" : "removed from"} ${name(a.user_id ?? b.user_id)}`;
    case "profiles": {
      const changes = [];
      if (a.is_super_admin !== b.is_super_admin && r.action === "update") changes.push(a.is_super_admin ? "made Super Admin" : "Super Admin removed");
      if (a.active !== b.active && r.action === "update") changes.push(a.active ? "reactivated" : "deactivated");
      if (r.action === "insert") changes.push("signed in for the first time");
      return `${name(a.id ?? b.id)}${changes.length ? " " + changes.join(", ") : " profile updated"}`;
    }
    case "departments":
      return r.action === "update" && a.name !== b.name ? `Department renamed: ${b.name} → ${a.name}` : `Department ${String(a.name ?? b.name)} ${r.action === "insert" ? "created" : r.action === "delete" ? "deleted" : "updated"}`;
    case "invitations":
      return `${String(a.email ?? b.email)} ${r.action === "insert" ? "invited" : r.action === "delete" ? "invitation withdrawn" : "invitation accepted"}`;
    default:
      return `${r.action} ${r.table_name}`;
  }
}

export default async function ActivityPage() {
  await requireSuperAdmin();
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("audit_log").select("*").order("created_at", { ascending: false }).limit(200),
    getPeople(supabase),
  ]);
  const rows = (data ?? []) as AuditRow[];
  const name = (id: unknown) => (typeof id === "string" ? displayName(people.byId.get(id)) : "Someone");
  return (
    <>
      <PageHeader title="Activity log" description="Permission changes (and, from Phase 3, money changes). Read-only; entries cannot be edited." />
      <Card>
        {rows.length ? (
          <ul className="divide-y divide-slate-50">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 px-5 py-2.5 text-sm">
                <span className="w-32 shrink-0 text-xs text-slate-400">{formatDateTime(r.created_at)}</span>
                <span className="flex-1 text-slate-800">{describe(r, name)}</span>
                <span className="text-xs text-slate-500">{r.actor_id ? `by ${name(r.actor_id)}` : "by system"} · {TABLES[r.table_name] ?? r.table_name}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={Activity} title="No activity yet" />}
      </Card>
    </>
  );
}
