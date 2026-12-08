// Shared helpers for the end-to-end check against a real Supabase project.
// Test accounts are test-<role>@<company domain>; cleanup removes everything they created.
import { createClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";

for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);
export const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!URL_ || !PUB || !SECRET) throw new Error("Supabase env missing (.env.local)");

export const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
export const userClient = () => createClient(URL_, PUB, { auth: { persistSession: false, autoRefreshToken: false } });

export const ROLES = [
  { key: "admin", name: "Test Admin", dept: null, head: false, finance: false, superAdmin: true },
  { key: "techhead", name: "Test Tech Head", dept: "technology", head: true },
  { key: "dev1", name: "Test Dev One", dept: "technology" },
  { key: "dev2", name: "Test Dev Two", dept: "technology" },
  { key: "mkthead", name: "Test Mkt Head", dept: "marketing", head: true },
  { key: "mktmember", name: "Test Mkt Member", dept: "marketing" },
  { key: "finance", name: "Test Finance", dept: "finance", finance: true },
  { key: "brhead", name: "Test BR Head", dept: "business-relations", head: true },
  { key: "ankith", name: "Test Ankith", dept: "business-relations" },
  { key: "rohan", name: "Test Rohan", dept: "business-relations" },
  { key: "aabh", name: "Test Aabh", dept: "business-relations" },
  { key: "ops", name: "Test Ops", dept: "operations" },
];

export async function domain() {
  const { data } = await admin.from("app_settings").select("company_domain").single();
  return data.company_domain;
}

export const emailFor = (key, d) => `test-${key}@${d}`;

/** Removes every trace of test accounts. Activity log entries after `auditFrom` are removed too,
 *  and so are notifications the run sent to real people (e.g. "expense to approve") after `since`. */
export async function cleanup({ auditFrom, since } = {}) {
  const d = await domain();
  const like = `test-%@${d}`;
  // Phase 4 first, because brands reference the accounts that created them: test brands (their
  // history, onboarding and credential records cascade), test lists, and the access log.
  await must(admin.from("brands").delete().like("name", "E2E %"));
  await must(admin.from("brand_lists").delete().like("name", "E2E %"));
  await must(admin.from("credential_access_log").delete().like("brand_name", "E2E %"));
  const { data: profs } = await admin.from("profiles").select("id").like("email", like);
  const ids = (profs ?? []).map((p) => p.id);
  const out = {};
  if (ids.length) {
    const inList = `(${ids.join(",")})`;
    // Tasks and projects created by, or assigned to, test accounts.
    const { data: tks } = await admin.from("tasks").select("id").or(`created_by.in.${inList},assignee_id.in.${inList}`);
    const taskIds = (tks ?? []).map((t) => t.id);
    if (taskIds.length) {
      await must(admin.from("task_notes").delete().in("task_id", taskIds));
      await must(admin.from("tasks").delete().in("id", taskIds));
    }
    await must(admin.from("task_notes").delete().in("author_id", ids));
    const { data: prj } = await admin.from("projects").select("id").in("created_by", ids);
    const prjIds = (prj ?? []).map((p) => p.id);
    if (prjIds.length) {
      await must(admin.from("tasks").delete().in("project_id", prjIds));
      await must(admin.from("projects").delete().in("id", prjIds));
    }
    out.tasks = taskIds.length; out.projects = prjIds.length;
    // Phase 3: expenses (and their receipt files), budgets, reviews, closed periods, categories.
    const { data: exps } = await admin.from("expenses").select("id, receipt_path")
      .or(`submitted_by.in.${inList},paid_by.in.${inList},approver_id.in.${inList}`);
    const files = (exps ?? []).map((e) => e.receipt_path).filter(Boolean);
    if (files.length) await admin.storage.from("receipts").remove(files);
    const { data: leftovers } = await admin.storage.from("receipts").list("", { limit: 1000 });
    for (const folder of leftovers ?? []) {
      if ((exps ?? []).some((e) => e.id === folder.name)) {
        const { data: inner } = await admin.storage.from("receipts").list(folder.name);
        if (inner?.length) await admin.storage.from("receipts").remove(inner.map((f) => `${folder.name}/${f.name}`));
      }
    }
    if ((exps ?? []).length) await must(admin.from("expenses").delete().in("id", exps.map((e) => e.id)));
    out.expenses = (exps ?? []).length;
    await must(admin.from("budgets").delete().in("set_by", ids));
    await must(admin.from("performance_reviews").delete().in("reviewer_id", ids));
    await must(admin.from("settlement_periods").delete().in("closed_by", ids));
    // Phase 2 rows created by test accounts (meetings, invitees, activity cascade with the user).
    await must(admin.from("kpi_values").delete().in("recorded_by", ids));
    await must(admin.from("kpis").delete().in("created_by", ids));
    await must(admin.from("weekly_targets").delete().in("set_by", ids));
    await must(admin.from("target_metrics").delete().in("created_by", ids));
    for (const id of ids) {
      const r = await admin.auth.admin.deleteUser(id);
      if (r.error) throw r.error;
    }
  }
  await must(admin.from("invitations").delete().like("email", like));
  await must(admin.from("departments").delete().like("slug", "e2e-%"));
  await must(admin.from("expense_categories").delete().like("name", "E2E %"));
  if (since) {
    await must(admin.from("notifications").delete().gte("created_at", since)
      .in("kind", ["expense_submitted", "budget_alert", "task_blocked", "meeting_invite", "meeting_cancelled"]));
  }
  out.users = ids.length;
  if (auditFrom != null) {
    await must(admin.from("audit_log").delete().gt("id", auditFrom));
  }
  return out;
}

async function must(p) {
  const r = await p;
  if (r.error) throw r.error;
  return r;
}
