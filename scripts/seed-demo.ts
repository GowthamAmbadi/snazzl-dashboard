// Demo data for local development and demos. NEVER run against production.
//   npm run seed:demo                     (local Supabase only)
//   npm run seed:demo -- --target-is-not-production   (a separate, non-production project)
// Creates demo users with password "demo-password-123" (sign in via the local demo form).
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./_env";

const PASSWORD = "demo-password-123";

async function main() {
  const { url, secret } = loadEnv();
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(url);
  if (!local && !process.argv.includes("--target-is-not-production")) {
    console.error(`Refusing to seed ${url}: demo data must never reach production.\n` +
      "If this is a separate test project, re-run with --target-is-not-production.");
    process.exit(1);
  }
  const db = createClient(url, secret, { auth: { persistSession: false } });

  const { count } = await db.from("tasks").select("id", { count: "exact", head: true });
  if ((count ?? 0) > 0) {
    console.error("This database already has tasks. Demo seed only runs on an empty database.");
    process.exit(1);
  }

  const { data: settings } = await db.from("app_settings").select("company_domain").single();
  let domain = settings?.company_domain as string | null;
  if (!domain) {
    domain = "snazzl.test";
    await db.from("app_settings").update({ company_domain: domain }).eq("id", 1);
  }

  // Departments
  const deptDefs = [
    { name: "Technology", slug: "technology", uses_projects: true, kind: "standard" },
    { name: "Marketing", slug: "marketing", uses_projects: false, kind: "standard" },
    { name: "Operations", slug: "operations", uses_projects: false, kind: "standard" },
    { name: "Finance", slug: "finance", uses_projects: false, kind: "standard" },
    { name: "Business Relations", slug: "business-relations", uses_projects: false, kind: "business_relations" },
  ];
  const { data: existingDepts } = await db.from("departments").select("id, slug");
  for (const d of deptDefs) {
    if (!existingDepts?.some((x) => x.slug === d.slug)) {
      const r = await db.from("departments").insert(d);
      if (r.error) throw r.error;
    }
  }
  const { data: depts } = await db.from("departments").select("id, slug");
  const dept = (slug: string) => depts!.find((d) => d.slug === slug)!.id;

  // People
  const people = [
    { key: "admin", name: "Asha Admin", dept: null, head: false, finance: false, superAdmin: true },
    { key: "techhead", name: "Vikram Rao", dept: "technology", head: true, finance: false },
    { key: "dev1", name: "Neha Iyer", dept: "technology", head: false, finance: false },
    { key: "dev2", name: "Arjun Mehta", dept: "technology", head: false, finance: false },
    { key: "mkthead", name: "Priya Nair", dept: "marketing", head: true, finance: false },
    { key: "mkt1", name: "Karan Shah", dept: "marketing", head: false, finance: false },
    { key: "opshead", name: "Sanjay Kumar", dept: "operations", head: true, finance: false },
    { key: "ops1", name: "Divya Reddy", dept: "operations", head: false, finance: false },
    { key: "finhead", name: "Meera Joshi", dept: "finance", head: true, finance: true },
    { key: "fin1", name: "Rahul Verma", dept: "finance", head: false, finance: true },
    { key: "brmember", name: "Ankith Demo", dept: "business-relations", head: false, finance: false },
  ];
  const ids: Record<string, string> = {};
  for (const p of people) {
    const email = `demo.${p.key}@${domain}`;
    const inv = await db.from("invitations").upsert({
      email, full_name: p.name, department_id: p.dept ? dept(p.dept) : null, is_head: p.head,
      roles: p.finance ? ["finance"] : [], make_super_admin: Boolean(p.superAdmin),
    }, { onConflict: "email" });
    if (inv.error) throw inv.error;
    const res = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: p.name } });
    if (res.error && !/already/i.test(res.error.message)) throw res.error;
    const { data: prof } = await db.from("profiles").select("id").eq("email", email).single();
    ids[p.key] = prof!.id;
  }

  // Technology projects and tasks
  const today = new Date();
  const day = (n: number) => new Date(today.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const { data: projects, error: pErr } = await db.from("projects").insert([
    { department_id: dept("technology"), name: "Checkout revamp", description: "Faster, simpler checkout on web and app.", due_date: day(30), created_by: ids.techhead },
    { department_id: dept("technology"), name: "Partner catalogue tool", description: "Let Operations upload brand catalogues in bulk.", due_date: day(60), created_by: ids.techhead },
  ]).select("id, name");
  if (pErr) throw pErr;
  const proj = (name: string) => projects!.find((p) => p.name === name)!.id;

  const t = (o: Record<string, unknown>) => ({ priority: "medium", effort: "M", status: "todo", progress: 0, description: "", ...o });
  const tasks = [
    t({ department_id: dept("technology"), project_id: proj("Checkout revamp"), title: "Design new cart page", assignee_id: ids.dev1, effort: "M", status: "done", due_date: day(-5), created_by: ids.techhead }),
    t({ department_id: dept("technology"), project_id: proj("Checkout revamp"), title: "UPI intent flow", assignee_id: ids.dev1, effort: "L", status: "in_progress", progress: 40, due_date: day(4), priority: "high", created_by: ids.techhead }),
    t({ department_id: dept("technology"), project_id: proj("Checkout revamp"), title: "Address autocomplete", assignee_id: ids.dev2, effort: "S", due_date: day(-2), created_by: ids.techhead }),
    t({ department_id: dept("technology"), project_id: proj("Partner catalogue tool"), title: "CSV upload parser", assignee_id: ids.dev2, effort: "L", status: "blocked", progress: 20, due_date: day(10), created_by: ids.techhead }),
    t({ department_id: dept("technology"), project_id: proj("Partner catalogue tool"), title: "Image resizing service", assignee_id: ids.dev1, effort: "M", due_date: day(14), created_by: ids.techhead }),
    t({ department_id: dept("marketing"), title: "Diwali campaign creatives", assignee_id: ids.mkt1, effort: "L", status: "in_review", progress: 80, due_date: day(2), priority: "urgent", created_by: ids.mkthead }),
    t({ department_id: dept("marketing"), title: "Instagram reels plan for January", assignee_id: ids.mkt1, effort: "M", due_date: day(12), created_by: ids.mkthead }),
    t({ department_id: dept("operations"), title: "Courier rate comparison", assignee_id: ids.ops1, effort: "M", status: "in_progress", progress: 50, due_date: day(-1), created_by: ids.opshead }),
    t({ department_id: dept("finance"), title: "GST filing for November", assignee_id: ids.fin1, effort: "M", due_date: day(6), priority: "high", created_by: ids.finhead }),
  ];
  const tr = await db.from("tasks").insert(tasks);
  if (tr.error) throw tr.error;

  console.log(`Demo data created on ${url}`);
  console.log(`Sign in (local demo form, NEXT_PUBLIC_ENABLE_DEV_LOGIN=true) with password "${PASSWORD}":`);
  for (const p of people) console.log(`  demo.${p.key}@${domain}  ${p.name}${p.superAdmin ? " (Super Admin)" : p.head ? " (Head)" : ""}${p.finance ? " (Finance)" : ""}`);
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
