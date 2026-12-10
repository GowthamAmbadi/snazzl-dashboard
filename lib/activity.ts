// Turning Activity log rows (table, before, after) into sentences a person can read.

export interface AuditRow {
  id: number;
  actor_id: string | null;
  action: "insert" | "update" | "delete" | string;
  table_name: string;
  row_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
}

export const AREAS = [
  { key: "people", label: "People & access", tables: ["profiles", "profile_private", "department_members", "user_roles", "invitations", "departments", "app_settings", "performance_reviews"] },
  { key: "work", label: "Tasks & projects", tables: ["tasks", "task_notes", "projects", "project_members"] },
  { key: "kpis", label: "KPIs & targets", tables: ["kpis", "kpi_values", "target_metrics", "weekly_targets", "activity_logs"] },
  { key: "meetings", label: "Meetings", tables: ["meetings", "meeting_invitees", "google_connections"] },
  { key: "money", label: "Money", tables: ["expenses", "budgets", "expense_categories", "settlement_periods"] },
  { key: "br", label: "Business Relations", tables: ["brand_lists", "brand_list_members", "brands", "onboarded_brands", "partner_credentials", "partner_credential_secrets", "credential_access_log"] },
] as const;

export const areaOf = (table: string) => AREAS.find((a) => (a.tables as readonly string[]).includes(table));

/** What a row is called in a sentence. */
const NOUN: Record<string, string> = {
  profiles: "profile", profile_private: "date of birth", department_members: "department membership", user_roles: "role",
  invitations: "invitation", departments: "department", app_settings: "company settings", performance_reviews: "review",
  tasks: "task", task_notes: "note", projects: "project", project_members: "project member",
  kpis: "KPI", kpi_values: "KPI value", target_metrics: "target metric", weekly_targets: "weekly target", activity_logs: "activity entry",
  meetings: "meeting", meeting_invitees: "meeting invitee", google_connections: "Google Calendar connection",
  expenses: "expense", budgets: "budget", expense_categories: "expense category", settlement_periods: "settlement period",
  brand_lists: "brand list", brand_list_members: "brand list member", brands: "brand", onboarded_brands: "onboarded brand",
  partner_credentials: "partner details", partner_credential_secrets: "partner password", credential_access_log: "partner password",
};

/** Fields not worth showing in the details (ids and bookkeeping). */
const NOISE = new Set(["id", "created_at", "updated_at", "added_at", "joined_at"]);

const LABELS: Record<string, string> = {
  full_name: "Name", is_super_admin: "Super Admin", is_head: "Head", assignee_id: "Assigned to", department_id: "Department",
  project_id: "Project", due_date: "Due date", payee: "Paid to", expense_date: "Date", category_id: "Category", approver_id: "Decided by",
  submitted_by: "Submitted by", paid_by: "Paid by", owner_id: "Owner", user_id: "Person", poc: "Snazzl. POC", list_id: "Brand list",
  brand_id: "Brand", credential_id: "Partner", metric_id: "Metric", kpi_id: "KPI", created_by: "Created by", set_by: "Set by",
  updated_by: "Changed by", password_enc: "Password", refresh_token_enc: "Google token", date_of_birth: "Date of birth",
  work_phone: "Work phone", job_title: "Job title", avatar_url: "Photo", profile_completed_at: "Profile completed",
  department_ids: "Departments", head_department_ids: "Head of", make_super_admin: "Super Admin", accepted_at: "Accepted",
  catalogue_status: "Catalogue", status: "Status",
};
export const fieldLabel = (k: string) => LABELS[k] ?? (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " "));

export interface Names { person: (id: string) => string | undefined; other: (id: string) => string | undefined }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatValue(v: unknown, names: Names): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && UUID.test(v)) return names.person(v) ?? names.other(v) ?? "(removed)";
  if (Array.isArray(v)) return v.length ? v.map((x) => formatValue(x, names)).join(", ") : "—";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 90 ? s.slice(0, 87) + "…" : s;
}

/** A field's value as shown in the details: photos as words, not web addresses. */
export function formatField(field: string, v: unknown, names: Names): string {
  if (field === "avatar_url") return v ? "Photo" : "No photo";
  return formatValue(v, names);
}

/** Changed fields of an update; all meaningful fields of an insert or delete. */
export function changes(r: AuditRow): { field: string; from: unknown; to: unknown }[] {
  const b = r.before ?? {}, a = r.after ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !NOISE.has(k));
  if (r.action === "update") return keys.filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k])).map((k) => ({ field: k, from: b[k], to: a[k] }));
  const src = r.action === "insert" ? a : b;
  return keys.filter((k) => src[k] !== null && src[k] !== "" && !(Array.isArray(src[k]) && !(src[k] as unknown[]).length))
    .map((k) => ({ field: k, from: r.action === "delete" ? src[k] : undefined, to: r.action === "insert" ? src[k] : undefined }));
}

/** The thing that changed, by name: task title, brand name, person… */
function subject(r: AuditRow, names: Names): string {
  const x = { ...(r.before ?? {}), ...(r.after ?? {}) } as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const ref = (v: unknown) => (typeof v === "string" ? names.person(v) ?? names.other(v) ?? "" : "");
  switch (r.table_name) {
    case "profiles": return str(x.full_name) || str(x.email);
    case "profile_private": case "department_members": case "user_roles": case "google_connections": return ref(x.user_id);
    case "tasks": return str(x.title);
    case "task_notes": return ref(x.task_id);
    case "projects": case "kpis": case "departments": case "brand_lists": case "brands": case "expense_categories": return str(x.name);
    case "project_members": return `${ref(x.user_id)} · ${ref(x.project_id)}`;
    case "meetings": return str(x.title);
    case "meeting_invitees": return `${ref(x.user_id)} · ${ref(x.meeting_id)}`;
    case "invitations": return str(x.email);
    case "expenses": return `${str(x.payee)}${x.amount ? ` · ₹${Number(x.amount).toLocaleString("en-IN")}` : ""}`;
    case "budgets": return `${x.department_id ? ref(x.department_id) : "Company-wide"} · ${str(x.month).slice(0, 7)}`;
    case "target_metrics": return str(x.label);
    case "weekly_targets": case "activity_logs": return `${ref(x.user_id)} · ${ref(x.metric_id)}`;
    case "kpi_values": return ref(x.kpi_id);
    case "performance_reviews": return ref(x.user_id);
    case "brand_list_members": return `${ref(x.user_id)} · ${ref(x.list_id)}`;
    case "onboarded_brands": case "partner_credentials": return ref(x.brand_id);
    case "partner_credential_secrets": case "credential_access_log": return ref(x.credential_id);
    default: return "";
  }
}

export function sentence(r: AuditRow, names: Names): string {
  const who = r.actor_id ? names.person(r.actor_id) ?? "Someone" : "System";
  const what = subject(r, names);
  const quoted = what ? ` "${what}"` : "";
  const a = (r.after ?? {}) as Record<string, unknown>, b = (r.before ?? {}) as Record<string, unknown>;
  // Special cases that read better than "updated X".
  if (r.table_name === "credential_access_log") {
    const act = String(a.action);
    return `${who} ${act === "view" ? "viewed" : act === "set" ? "changed" : "imported"} the password for${quoted}`;
  }
  if (r.table_name === "partner_credential_secrets") return `${who} ${r.action === "delete" ? "removed" : "changed"} the password for${quoted}`;
  if (r.table_name === "profiles" && r.action === "insert") return `${what || "Someone"} signed in for the first time`;
  if (r.table_name === "profiles" && r.action === "update") {
    if (a.is_super_admin !== b.is_super_admin) return `${who} ${a.is_super_admin ? "made" : "removed"}${quoted} ${a.is_super_admin ? "a Super Admin" : "as Super Admin"}`;
    if (a.active !== b.active) return `${who} ${a.active ? "reactivated" : "deactivated"}${quoted}`;
  }
  if (r.table_name === "department_members") {
    const dept = names.other(String(a.department_id ?? b.department_id)) ?? "a department";
    if (r.action === "update" && a.is_head !== b.is_head) return `${who} ${a.is_head ? "made" : "removed"}${quoted} ${a.is_head ? "head of" : "as head of"} ${dept}`;
    return `${who} ${r.action === "insert" ? "added" : "removed"}${quoted} ${r.action === "insert" ? "to" : "from"} ${dept}`;
  }
  if (r.table_name === "user_roles") return `${who} ${r.action === "insert" ? "gave" : "removed"} the ${String(a.role ?? b.role)} role ${r.action === "insert" ? "to" : "from"}${quoted}`;
  if (r.table_name === "invitations" && r.action === "update" && a.accepted_at && !b.accepted_at) return `${what} accepted their invitation`;
  if (r.table_name === "tasks" && r.action === "update" && a.status !== b.status) return `${who} moved task${quoted} to ${String(a.status).replace(/_/g, " ")}`;
  if (r.table_name === "expenses" && r.action === "update" && a.status !== b.status) return `${who} marked expense${quoted} ${String(a.status)}`;
  if (r.table_name === "brands" && r.action === "update" && a.stage !== b.stage) return `${who} moved brand${quoted} to ${String(a.stage).replace(/_/g, " ")}`;
  // Catalogue work: Operations marks a partner's catalogue updated; BR tracks catalogue progress.
  const CATALOGUE: Record<string, string> = { pending: "pending", half_done: "half done", done: "done" };
  const PARTNER: Record<string, string> = { details_needed: "details needed", ready_to_onboard: "ready to onboard", onboarded: "onboarded" };
  if (r.table_name === "onboarded_brands" && r.action === "update" && a.catalogue_status !== b.catalogue_status)
    return `${who} set the catalogue for${quoted} to ${CATALOGUE[String(a.catalogue_status)] ?? String(a.catalogue_status)}`;
  if (r.table_name === "partner_credentials" && r.action === "update" && a.status !== b.status)
    return b.status === "details_needed" && a.status === "ready_to_onboard"
      ? `${who} marked the catalogue updated for${quoted} (now ready to onboard)`
      : `${who} moved partner${quoted} to ${PARTNER[String(a.status)] ?? String(a.status)}`;
  const verb = r.action === "insert" ? "added" : r.action === "delete" ? "deleted" : "updated";
  return `${who} ${verb} ${NOUN[r.table_name] ?? r.table_name.replace(/_/g, " ")}${quoted}`;
}
