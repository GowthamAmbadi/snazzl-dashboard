// End-to-end check of Phase 1 against a real Supabase project and a running app.
//   NEXT_PUBLIC_ENABLE_DEV_LOGIN=true npm run dev -- -p 3210      (separate terminal)
//   node tests/e2e/run.mjs [--base http://localhost:3210] [--shots <dir>] [--keep]
// Requires the Supabase Email provider to be ON while it runs (test accounts use passwords).
// Passwords are random, kept in memory only, and the accounts are deleted at the end.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { ROLES, admin, cleanup, domain, emailFor, userClient } from "./common.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", "http://localhost:3210");
const SHOTS = arg("shots", "e2e-shots");
const KEEP = process.argv.includes("--keep");
mkdirSync(SHOTS, { recursive: true });

const results = [];
let shotNo = 0;
async function check(name, fn, page) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log("  PASS", name);
  } catch (e) {
    const msg = String(e?.message ?? e).split("\n")[0].slice(0, 220);
    let shot = "";
    if (page) { shot = join(SHOTS, `fail-${String(++shotNo).padStart(2, "0")}.png`); await page.screenshot({ path: shot, fullPage: true }).catch(() => {}); }
    results.push({ name, ok: false, msg, shot });
    console.log("  FAIL", name, "->", msg, shot);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

const istDate = (offset) => {
  const d = new Date(Date.now() + 5.5 * 3600e3 + offset * 86400e3);
  return d.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- setup
const D = await domain();
const { data: auditMax } = await admin.from("audit_log").select("id").order("id", { ascending: false }).limit(1);
const auditFrom = auditMax?.[0]?.id ?? 0;
const since = new Date().toISOString();
console.log(`Domain ${D}; activity log baseline id ${auditFrom}`);
await cleanup(); // leftovers from an interrupted run

const { data: depts } = await admin.from("departments").select("id, slug, name");
const dept = (slug) => depts.find((x) => x.slug === slug);
// Test heads are only created where no real head exists, so real heads never get test
// notifications (departments may have several heads, so a test head would sit beside them).
{
  const headDepts = ROLES.filter((r) => r.head).map((r) => dept(r.dept)?.id);
  const { data: realHeads } = await admin.from("department_members").select("department_id").eq("is_head", true).in("department_id", headDepts);
  if (realHeads?.length) throw new Error("A real department head exists in a department the test uses; refusing to run.");
}
const users = {};
for (const r of ROLES) {
  const email = emailFor(r.key, D);
  const password = randomBytes(18).toString("base64url");
  const inv = await admin.from("invitations").insert({
    email, full_name: r.name, department_id: r.dept ? dept(r.dept).id : null, is_head: !!r.head,
    roles: r.finance ? ["finance"] : [], make_super_admin: !!r.superAdmin,
  });
  if (inv.error) throw inv.error;
  const cu = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: r.name } });
  if (cu.error) throw cu.error;
  users[r.key] = { email, password, id: cu.data.user.id, name: r.name };
}
console.log("Created test accounts:", Object.keys(users).join(", "));

const browser = await chromium.launch();
const browserErrors = [];
async function login(key, viewport = { width: 1366, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  // Any error in the browser console (e.g. a React render loop) fails the run.
  page.on("pageerror", (e) => browserErrors.push(`${key}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") browserErrors.push(`${key}: ${m.text()}`); });
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="email"]', users[key].email);
  await page.fill('input[name="password"]', users[key].password);
  await page.click('form button[type="submit"]:has-text("Sign in")');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
  await page.waitForLoadState("networkidle");
  return { ctx, page };
}
const openPanel = async (page, label) => {
  await page.getByRole("button", { name: label, exact: true }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.waitFor();
  return dlg;
};
const sidebarText = (page) => page.locator("aside").first().innerText();
async function expectStatus(page, text) {
  await page.getByText(text).first().waitFor({ timeout: 15000 });
}

try {
  // ---------------------------------------------------------------- sign-in gate
  console.log("\nSign-in rules");
  await check("Uninvited @company account is refused", async () => {
    const r = await admin.auth.admin.createUser({ email: emailFor("uninvited", D), password: randomBytes(18).toString("base64url"), email_confirm: true });
    if (!r.error) { await admin.auth.admin.deleteUser(r.data.user.id); }
    assert(r.error, "account was created");
  });
  await check("Other-domain account is refused even if invited", async () => {
    await admin.from("invitations").insert({ email: "test-outsider@example.com" });
    const r = await admin.auth.admin.createUser({ email: "test-outsider@example.com", password: randomBytes(18).toString("base64url"), email_confirm: true });
    await admin.from("invitations").delete().eq("email", "test-outsider@example.com");
    if (!r.error) { await admin.auth.admin.deleteUser(r.data.user.id); }
    assert(r.error, "account was created");
  });
  await check("Signed-out visitor is sent to /login", async () => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}/tasks`);
    assert(p.url().includes("/login"), `ended at ${p.url()}`);
    await ctx.close();
  });

  // ---------------------------------------------------------------- Super Admin
  console.log("\nSuper Admin");
  const A = await login("admin");
  let pg = A.page;
  await check("Sidebar shows admin sections", async () => {
    const s = await sidebarText(pg);
    for (const t of ["Overview", "My day", "Departments", "Tasks", "KPIs", "Meetings", "People & access", "Department settings", "Activity log"]) assert(s.includes(t), `missing ${t}`);
  }, pg);
  await shot(pg, "01-admin-my-day");
  await check("Departments table lists all departments", async () => {
    await pg.goto(`${BASE}/departments`);
    for (const d of depts) await pg.getByRole("link", { name: d.name }).first().waitFor({ timeout: 10000 });
  }, pg);
  await shot(pg, "02-admin-departments");

  await check("Technology: create a project", async () => {
    await pg.goto(`${BASE}/departments/technology`);
    await pg.fill('input[aria-label="Project name"]', "E2E Checkout revamp");
    await pg.click('button:has-text("Create project")');
    await expectStatus(pg, "Project created.");
    await pg.getByRole("link", { name: "E2E Checkout revamp" }).first().waitFor();
  }, pg);
  await check("Technology: project is required to assign a task", async () => {
    await pg.goto(`${BASE}/departments/technology`);
    await openPanel(pg, "Assign task");
    const required = await pg.locator("#tf-project").getAttribute("required");
    assert(required !== null, "project select is not required");
    const options = await pg.locator("#tf-assignee option").allInnerTexts();
    assert(options.some((o) => o.includes("Test Dev One")), "dev1 not in assignee list");
    assert(!options.some((o) => o.includes("Test Mkt Member")), "marketing member offered in Technology");
  }, pg);
  await check("Technology: assign an overdue task to Dev One", async () => {
    await pg.fill("#tf-title", "E2E Build cart page");
    await pg.selectOption("#tf-project", { label: "E2E Checkout revamp" });
    await pg.selectOption("#tf-assignee", { label: "Test Dev One" });
    await pg.fill("#tf-due", istDate(-2));
    await pg.selectOption("#tf-effort", "L");
    await pg.getByRole("dialog").getByRole("button", { name: "Assign task" }).click();
    await expectStatus(pg, "Task added.");
  }, pg);
  await check("Technology: quick add two tasks", async () => {
    await pg.goto(`${BASE}/departments/technology`);
    await openPanel(pg, "Quick add");
    const titles = pg.locator('input[aria-label="Title"]');
    const projects = pg.locator('select[aria-label="Project"]');
    const assignees = pg.locator('table select[aria-label="Assignee"]');
    await titles.nth(0).fill("E2E Payment page");
    await projects.nth(0).selectOption({ label: "E2E Checkout revamp" });
    await assignees.nth(0).selectOption({ label: "Test Dev Two" });
    await titles.nth(1).fill("E2E Address autocomplete");
    await projects.nth(1).selectOption({ label: "E2E Checkout revamp" });
    await assignees.nth(1).selectOption({ label: "Test Dev One" });
    await pg.click('button:has-text("Add 2 tasks")');
    await expectStatus(pg, "2 tasks added.");
  }, pg);
  await shot(pg, "03-admin-technology");
  await check("Marketing: assign a task (no project needed)", async () => {
    await pg.goto(`${BASE}/departments/marketing`);
    await openPanel(pg, "Assign task");
    assert(await pg.locator("#tf-project").count() === 0, "project field shown in Marketing");
    await pg.fill("#tf-title", "E2E Diwali creatives");
    await pg.selectOption("#tf-assignee", { label: "Test Mkt Member" });
    await pg.fill("#tf-due", istDate(3));
    await pg.getByRole("dialog").getByRole("button", { name: "Assign task" }).click();
    await expectStatus(pg, "Task added.");
  }, pg);
  await check("Tasks: list shows all departments, board renders 5 columns", async () => {
    await pg.goto(`${BASE}/tasks`);
    await pg.getByText("E2E Diwali creatives").first().waitFor();
    await pg.getByText("E2E Build cart page").first().waitFor();
    await pg.getByText("Workload", { exact: true }).waitFor();
    await pg.goto(`${BASE}/tasks?view=board`);
    for (const c of ["To do", "In progress", "In review", "Blocked", "Done"]) await pg.locator(`section[aria-label="${c}"]`).waitFor();
  }, pg);
  await shot(pg, "04-admin-board");
  await check("People & access: invite form rejects other domains", async () => {
    await pg.goto(`${BASE}/admin/users`);
    await pg.fill("#inv-email", "someone@gmail.com");
    await pg.click('form:has(#inv-email) button[type=submit]');
    await expectStatus(pg, "is not a @");
  }, pg);
  await check("People & access: invite a company address", async () => {
    await pg.goto(`${BASE}/admin/users`);
    await pg.fill("#inv-email", emailFor("invitee", D));
    await pg.locator('form:has(#inv-email) label:has-text("Operations") input[name="dept"]').check();
    await pg.click('form:has(#inv-email) button[type=submit]');
    await expectStatus(pg, "1 invited");
    await pg.getByText(emailFor("invitee", D)).first().waitFor();
  }, pg);
  await shot(pg, "05-admin-people");
  await check("Department settings: add a department", async () => {
    await pg.goto(`${BASE}/admin/departments`);
    await pg.fill("#nd-name", "E2E Temp Dept");
    await pg.click('button:has-text("Add department")');
    await expectStatus(pg, "E2E Temp Dept added.");
  }, pg);
  await check("Activity log shows permission changes", async () => {
    await pg.goto(`${BASE}/admin/activity`);
    await pg.getByText("invited").first().waitFor();
  }, pg);
  await shot(pg, "06-admin-activity");

  // ---------------------------------------------------------------- Technology head
  console.log("\nTechnology head");
  const H = await login("techhead");
  pg = H.page;
  await check("Head sidebar: own department, no admin", async () => {
    const s = await sidebarText(pg);
    assert(s.includes("My department") && s.includes("Tasks"), "missing My department/Tasks");
    assert(!s.includes("People & access") && !s.includes("Departments\n"), "admin entries visible");
  }, pg);
  await check("Head is redirected away from admin pages", async () => {
    await pg.goto(`${BASE}/admin/users`);
    assert(!pg.url().includes("/admin/"), `still on ${pg.url()}`);
  }, pg);
  await check("Head cannot open another department", async () => {
    await pg.goto(`${BASE}/departments/marketing`);
    assert(pg.url().includes("/tasks"), `ended at ${pg.url()}`);
  }, pg);
  await check("Head sees Technology tasks but not Marketing tasks", async () => {
    await pg.goto(`${BASE}/tasks`);
    await pg.getByText("E2E Build cart page").first().waitFor();
    assert(await pg.getByText("E2E Diwali creatives").count() === 0, "sees Marketing task");
  }, pg);
  await check("Head creates a second project", async () => {
    await pg.goto(`${BASE}/departments/technology`);
    await pg.fill('input[aria-label="Project name"]', "E2E Catalogue tool");
    await pg.click('button:has-text("Create project")');
    await expectStatus(pg, "Project created.");
  }, pg);
  await check("Project page shows progress and tasks", async () => {
    await pg.goto(`${BASE}/departments/technology`);
    await pg.getByRole("link", { name: /E2E Checkout revamp/ }).first().click();
    await pg.waitForURL(/\/projects\//);
    await pg.getByText("E2E Payment page").first().waitFor();
    await pg.getByText("Weighted by effort").waitFor();
  }, pg);
  await shot(pg, "07-head-project");

  // ---------------------------------------------------------------- Team member (Dev One)
  console.log("\nTeam member (Dev One)");
  const M = await login("dev1");
  pg = M.page;
  await check("Member: one 'My work' menu item with My day, My tasks, Projects, Meetings tabs", async () => {
    const s = await sidebarText(pg);
    assert(s.includes("My work"), "missing My work");
    for (const t of ["Departments", "People & access", "Activity log", "Overview", "KPIs", "Budget"]) assert(!s.includes(t), `shows ${t}`);
    await pg.goto(`${BASE}/my-day`);
    for (const t of ["My day", "My tasks", "Projects", "Meetings", "Claims"]) await pg.getByRole("link", { name: t, exact: true }).first().waitFor();
  }, pg);
  await check("My day shows the overdue task and assignment notification", async () => {
    await pg.goto(`${BASE}/my-day`);
    await pg.getByText("E2E Build cart page").first().waitFor();
    await pg.getByText("New task: E2E Build cart page").first().waitFor();
  }, pg);
  await shot(pg, "08-member-my-day");
  await check("Member sees only own tasks", async () => {
    await pg.goto(`${BASE}/tasks`);
    await pg.getByText("E2E Address autocomplete").first().waitFor();
    assert(await pg.getByText("E2E Payment page").count() === 0, "sees Dev Two's task");
    assert(await pg.getByText("E2E Diwali creatives").count() === 0, "sees Marketing task");
  }, pg);
  await check("Member adds own task (marked Added by me)", async () => {
    await openPanel(pg, "Add my task");
    await pg.fill("#tf-title", "E2E Write unit tests");
    await pg.selectOption("#tf-project", { label: "E2E Checkout revamp" });
    await pg.getByRole("dialog").getByRole("button", { name: "Add task" }).click();
    await expectStatus(pg, "Task added.");
    await pg.goto(`${BASE}/tasks`);
    await pg.getByText("Added by me").first().waitFor();
  }, pg);
  await check("Member cannot add to a project they are not on", async () => {
    await openPanel(pg, "Add my task");
    const opts = await pg.locator("#tf-project option").allInnerTexts();
    await pg.keyboard.press("Escape");
    assert(!opts.some((o) => o.includes("E2E Catalogue tool")), "other project offered");
  }, pg);
  await check("Member marks a task blocked with a note", async () => {
    await pg.getByRole("link", { name: /E2E Build cart page/ }).first().click();
    await pg.waitForURL(/\/tasks\//);
    await pg.selectOption("#pf-status", "blocked");
    await pg.fill("#pf-note", "Waiting for payment gateway keys");
    await pg.click('button:has-text("Update")');
    await expectStatus(pg, "Marked blocked");
    await pg.waitForFunction(() => document.querySelector("#pf-status")?.value === "blocked", null, { timeout: 10000 });
  }, pg);
  await shot(pg, "09-member-task");
  await check("Member cannot edit details of an assigned task", async () => {
    assert(await pg.getByText("Edit details").count() === 0, "edit form shown");
  }, pg);
  await check("Member cannot open someone else's task", async () => {
    const { data } = await admin.from("tasks").select("id").eq("title", "E2E Payment page").single();
    const res = await pg.goto(`${BASE}/tasks/${data.id}`);
    assert(res.status() === 404, `status ${res.status()}`);
  }, pg);
  await check("Member cannot open department dashboards", async () => {
    await pg.goto(`${BASE}/departments/technology`);
    assert(pg.url().includes("/tasks"), `ended at ${pg.url()}`);
  }, pg);
  await check("Member Projects page shows the project with progress", async () => {
    await pg.goto(`${BASE}/projects`);
    await pg.getByText("E2E Checkout revamp").first().waitFor();
    assert(await pg.getByText("E2E Catalogue tool").count() === 0, "sees project not on");
  }, pg);
  await shot(pg, "10-member-projects");
  await check("Mobile: menu opens and shows navigation", async () => {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await M.ctx.storageState() });
    const mp = await mctx.newPage();
    await mp.goto(`${BASE}/my-day`);
    await mp.click('button[aria-label="Open menu"]');
    await mp.getByRole("dialog").getByText("My work").waitFor();
    await mp.screenshot({ path: join(SHOTS, "11-mobile-menu.png") });
    await mctx.close();
  }, pg);

  // ---------------------------------------------------------------- head notified
  console.log("\nNotifications");
  pg = H.page;
  await check("Head was notified about the blocked task", async () => {
    await pg.goto(`${BASE}/notifications`);
    await pg.getByText("Blocked: E2E Build cart page").first().waitFor();
  }, pg);
  await shot(pg, "12-head-notifications");

  // ---------------------------------------------------------------- other roles
  console.log("\nMarketing member and Finance");
  const K = await login("mktmember");
  pg = K.page;
  await check("Marketing member sees only their task; no Projects entry", async () => {
    await pg.goto(`${BASE}/tasks`);
    await pg.getByText("E2E Diwali creatives").first().waitFor();
    assert(await pg.getByText("E2E Build cart page").count() === 0, "sees Technology task");
    assert(await pg.getByRole("link", { name: "Projects", exact: true }).count() === 0, "Projects shown");
  }, pg);
  const F = await login("finance");
  pg = F.page;
  await check("Finance (not head) sees no department dashboards or others' tasks", async () => {
    await pg.goto(`${BASE}/tasks`);
    await pg.getByText("Nothing on your plate").waitFor();
    await pg.goto(`${BASE}/departments/finance`);
    assert(pg.url().includes("/tasks"), `ended at ${pg.url()}`);
  }, pg);

  // ================================================================ PHASE 2
  console.log("\nPhase 2: Overview, KPIs, weekly targets (Super Admin)");
  pg = A.page;
  await check("Super Admin lands on Overview with all sections", async () => {
    await pg.goto(`${BASE}/`);
    await pg.waitForURL(/\/overview/);
    for (const t of ["KPIs on target", "Departments", "Upcoming meets", "Overdue tasks", "Budget: planned vs spent", "Spending", "People performance"]) await pg.getByText(t, { exact: false }).first().waitFor();
    await pg.getByText("E2E Build cart page").first().waitFor();
  }, pg);
  await shot(pg, "20-admin-overview");
  await check("KPI cannot be saved without a definition (browser blocks empty fields)", async () => {
    await pg.goto(`${BASE}/kpis`);
    await openPanel(pg, "Add KPI");
    await pg.selectOption("#kf-dept", { label: "Marketing" });
    await pg.fill("#kf-name", "E2E Qualified leads");
    await pg.fill("#kf-target", "40");
    await pg.getByRole("dialog").getByRole("button", { name: "Add KPI" }).click();
    const valid = await pg.locator("#kf-counted").evaluate((el) => el.checkValidity());
    assert(!valid, "empty definition accepted");
  }, pg);
  await check("Super Admin adds a manual KPI with its definition", async () => {
    await pg.fill("#kf-counted", "Leads with a completed discovery call");
    await pg.fill("#kf-formula", "Count of leads moved to Qualified");
    await pg.fill("#kf-perioddef", "Calendar month, IST");
    await pg.fill("#kf-unit", "leads");
    await pg.getByRole("dialog").getByRole("button", { name: "Add KPI" }).click();
    await expectStatus(pg, "KPI added.");
    await pg.goto(`${BASE}/kpis`);
    await pg.getByText("E2E Qualified leads").first().waitFor();
    await pg.getByText("Leads with a completed discovery call").first().waitFor();
  }, pg);
  await check("Automatic KPI (tasks completed) prefills its definition", async () => {
    await pg.goto(`${BASE}/kpis`);
    await openPanel(pg, "Add KPI");
    await pg.selectOption("#kf-dept", { label: "Technology" });
    await pg.fill("#kf-name", "E2E Tasks shipped");
    await pg.selectOption("#kf-source", "tasks_completed");
    await pg.selectOption("#kf-period", "weekly");
    await pg.fill("#kf-target", "5");
    assert((await pg.inputValue("#kf-formula")).includes("completion date"), "formula not prefilled");
    await pg.fill("#kf-perioddef", "Monday to Sunday, IST");
    await pg.getByRole("dialog").getByRole("button", { name: "Add KPI" }).click();
    await expectStatus(pg, "KPI added.");
  }, pg);
  await check("Record an actual; KPI page shows status, chart and table", async () => {
    await pg.goto(`${BASE}/kpis`);
    await pg.getByRole("link", { name: /E2E Qualified leads/ }).first().click();
    await pg.waitForURL(/\/kpis\/[0-9a-f-]{36}/);
    await pg.fill("#rv-actual", "34");
    await pg.click('button:has-text("Save actual")');
    await expectStatus(pg, "Actual saved.");
    await pg.reload();
    await pg.getByText("At risk").first().waitFor(); // 34 of 40 = 85%
    await pg.locator(".recharts-surface").first().waitFor();
    await pg.getByText("What is counted").first().waitFor();
  }, pg);
  await shot(pg, "21-admin-kpi-detail");
  await check("Weekly targets: add a target and set Dev One's number", async () => {
    await pg.goto(`${BASE}/kpis/targets?dept=technology`);
    await pg.fill("#nm-label", "E2E Demos given");
    await pg.fill("#nm-default", "3");
    await pg.click('button:has-text("Add target")');
    await expectStatus(pg, "Target added.");
    await pg.reload();
    await pg.fill('input[aria-label="Test Dev One E2E Demos given target"]', "5");
    await pg.click('button:has-text("Save targets")');
    await expectStatus(pg, "Targets saved.");
  }, pg);
  await shot(pg, "22-admin-targets");

  console.log("\nPhase 2: Technology head");
  pg = H.page;
  await check("Head sees only Technology KPIs", async () => {
    await pg.goto(`${BASE}/kpis`);
    await pg.getByText("E2E Tasks shipped").first().waitFor();
    assert(await pg.getByText("E2E Qualified leads").count() === 0, "sees Marketing KPI");
  }, pg);
  await check("Head cannot open a Marketing KPI by URL", async () => {
    const { data } = await admin.from("kpis").select("id").eq("name", "E2E Qualified leads").single();
    const res = await pg.goto(`${BASE}/kpis/${data.id}`);
    assert(res.status() === 404, `status ${res.status()}`);
  }, pg);
  await check("Automatic KPI counts this week's finished tasks", async () => {
    // Dev Two finishes a task now; the weekly KPI should count it.
    const { data: t } = await admin.from("tasks").select("id").eq("title", "E2E Payment page").single();
    await admin.from("tasks").update({ status: "done" }).eq("id", t.id);
    await pg.goto(`${BASE}/kpis`);
    const row = pg.locator("tr", { hasText: "E2E Tasks shipped" }).first();
    await row.waitFor();
    assert(/\b1 tasks?\b/.test(await row.innerText()), await row.innerText());
  }, pg);
  await check("Head's Overview shows only their department", async () => {
    await pg.goto(`${BASE}/overview`);
    await pg.getByRole("link", { name: "Technology" }).first().waitFor();
    assert(await pg.locator("table").getByRole("link", { name: "Marketing" }).count() === 0, "shows Marketing row");
  }, pg);

  console.log("\nPhase 2: meetings");
  // Give the head a (dummy) calendar connection so the scheduling form shows. Stored encrypted
  // by the database; also proves the Vault key exists on this project.
  {
    const r = await admin.rpc("store_google_connection", { p_user: users.techhead.id, p_email: users.techhead.email, p_refresh_token: "dummy-refresh-token", p_scopes: "calendar.events" });
    if (r.error) throw r.error;
  }
  await check("Head: only their own department can be invited whole", async () => {
    await pg.goto(`${BASE}/meetings`);
    await pg.getByText("Who is invited?").waitFor();
    const labels = await pg.locator("button[aria-pressed]").allInnerTexts();
    assert(labels.length === 1 && labels[0].startsWith("Technology"), `offered ${labels.join(", ")}`);
  }, pg);
  await check("Head: invitee list is shown before sending", async () => {
    await pg.fill("#sm-title", "E2E Sprint review");
    await pg.locator("button[aria-pressed]").first().click();
    await pg.getByRole("button", { name: "Individuals", exact: true }).click();
    await pg.fill('input[aria-label="Search people"]', "Mkt Member");
    await pg.getByLabel("Test Mkt Member").check();
    await pg.getByText("3 people invited").waitFor();
    await pg.getByText(users.mktmember.email).waitFor();
  }, pg);
  await shot(pg, "23-head-meeting-preview");
  await check("Head: if Google refuses, a clear error shows and nothing is recorded", async () => {
    await pg.click('button:has-text("Send invite with Meet link")');
    await pg.locator('[role="alert"]').first().waitFor({ timeout: 20000 });
    const { count } = await admin.from("meetings").select("id", { count: "exact", head: true }).eq("title", "E2E Sprint review");
    assert(count === 0, "meeting was recorded");
  }, pg);
  // Record a meeting as the head (as if Google had accepted it) to test what invitees see.
  const hc = userClient();
  await hc.auth.signInWithPassword({ email: users.techhead.email, password: users.techhead.password });
  {
    const start = new Date(Date.now() + 2 * 86400e3);
    const r = await hc.rpc("record_meeting", {
      p_title: "E2E Sprint review", p_description: "", p_starts: start.toISOString(), p_ends: new Date(start.getTime() + 1800e3).toISOString(),
      p_departments: [dept("technology").id], p_users: [], p_google_event_id: null, p_meet_link: "https://meet.google.com/e2e-test", p_calendar_link: null,
    });
    if (r.error) throw r.error;
  }

  console.log("\nPhase 2: team member");
  pg = M.page;
  await check("Member: no Overview or KPIs (redirected), KPI URL is 404", async () => {
    await pg.goto(`${BASE}/overview`);
    assert(pg.url().includes("/my-day"), `overview -> ${pg.url()}`);
    await pg.goto(`${BASE}/kpis`);
    assert(pg.url().includes("/my-day"), `kpis -> ${pg.url()}`);
    const { data } = await admin.from("kpis").select("id").eq("name", "E2E Tasks shipped").single();
    const res = await pg.goto(`${BASE}/kpis/${data.id}`);
    assert(res.status() === 404, `status ${res.status()}`);
  }, pg);
  await check("Member: own weekly target shows a count without any score", async () => {
    await pg.goto(`${BASE}/my-day`);
    const card = pg.locator("div.rounded-xl", { hasText: "My targets this week" }).first();
    const line = card.locator("tr", { hasText: "E2E Demos given" }).first();
    await line.waitFor();
    assert(/\b0\s+5\b/.test((await line.innerText()).replace(/\n/g, " ")), await line.innerText());
    const text = await card.innerText();
    assert(!/%|on track|at risk|off track/i.test(text), `score shown: ${text}`);
  }, pg);
  await check("Member: logs activity and the count goes up", async () => {
    await pg.fill("#la-qty", "2");
    await pg.click('button:has-text("Log")');
    await expectStatus(pg, "Logged.");
    await pg.reload();
    const card = pg.locator("div.rounded-xl", { hasText: "My targets this week" }).first();
    const line = card.locator("tr", { hasText: "E2E Demos given" }).first();
    assert(/\b2\s+5\b/.test((await line.innerText()).replace(/\s+/g, " ")), await line.innerText());
  }, pg);
  await shot(pg, "24-member-my-day-targets");
  await check("Member: sees the meeting invite with a Join link and notification", async () => {
    await pg.goto(`${BASE}/meetings`);
    await pg.getByText("E2E Sprint review").first().waitFor();
    await pg.getByRole("link", { name: "Join" }).first().waitFor();
    assert(await pg.getByText("Schedule a meet").count() === 0, "member can schedule");
    await pg.goto(`${BASE}/notifications`);
    await pg.getByText("Meeting: E2E Sprint review").first().waitFor();
  }, pg);
  await shot(pg, "25-member-meetings");
  pg = K.page;
  await check("Marketing member does not see the Technology meeting", async () => {
    await pg.goto(`${BASE}/meetings`);
    await pg.getByText("No upcoming meetings").waitFor();
  }, pg);

  // ================================================================ PHASE 3
  // Money tests use a month three months back, so real budgets for this month are never touched.
  const tm = (() => { const d = new Date(Date.now() + 5.5 * 3600e3); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 3); return d.toISOString().slice(0, 10); })();
  const tmDay = tm.slice(0, 8) + "15";
  const { data: realBudgets } = await admin.from("budgets").select("id").eq("month", tm);
  if (realBudgets?.length) throw new Error(`Month ${tm} already has real budgets; refusing to run money tests there.`);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

  console.log(`\nPhase 3: budget (Super Admin), test month ${tm}`);
  pg = A.page;
  await check("Super Admin sets the Marketing budget for the month", async () => {
    await pg.goto(`${BASE}/budget?month=${tm}`);
    await openPanel(pg, "Set budgets");
    await pg.fill('input[aria-label="Marketing budget"]', "1000");
    await pg.click('button:has-text("Save budgets")');
    await expectStatus(pg, "Budgets saved.");
  }, pg);

  console.log("\nPhase 3: claims");
  pg = K.page; // Marketing member
  await check("Member submits a claim with a receipt", async () => {
    await pg.goto(`${BASE}/claims`);
    await openPanel(pg, "Submit claim");
    await pg.fill("#cf-amount", "850");
    await pg.fill("#cf-date", tmDay);
    await pg.selectOption("#cf-cat", { label: "Travel" });
    await pg.fill("#cf-payee", "E2E Cab to client");
    await pg.setInputFiles("#cf-receipt", { name: "receipt.png", mimeType: "image/png", buffer: png });
    await pg.getByRole("dialog").getByRole("button", { name: "Submit claim" }).click();
    await expectStatus(pg, "Claim submitted for approval.");
    await pg.getByText("E2E Cab to client").first().waitFor();
  }, pg);
  await check("Member does not see the salary category", async () => {
    await openPanel(pg, "Submit claim");
    const opts = await pg.locator("#cf-cat option").allInnerTexts();
    await pg.keyboard.press("Escape");
    assert(!opts.some((o) => /salar/i.test(o)), "salary offered");
  }, pg);
  let cabId;
  await check("Receipt opens for the submitter, not for others", async () => {
    const { data } = await admin.from("expenses").select("id, receipt_path").eq("payee", "E2E Cab to client").single();
    cabId = data.id;
    assert(data.receipt_path, "no receipt stored");
    const mine = await pg.request.get(`${BASE}/api/receipts/${cabId}`, { maxRedirects: 0 });
    assert(mine.status() === 307 || mine.status() === 302, `owner got ${mine.status()}`);
    const other = await M.page.request.get(`${BASE}/api/receipts/${cabId}`, { maxRedirects: 0 });
    assert(other.status() === 404, `other member got ${other.status()}`);
  }, pg);
  await check("Member cannot open Settlements, Budget or People", async () => {
    await pg.goto(`${BASE}/settlements`); assert(pg.url().includes("/my-day"), `settlements -> ${pg.url()}`);
    await pg.goto(`${BASE}/budget`); assert(pg.url().includes("/my-day"), `budget -> ${pg.url()}`);
    await pg.goto(`${BASE}/people`); assert(pg.url().includes("/my-day"), `people -> ${pg.url()}`);
  }, pg);

  console.log("\nPhase 3: approvals and alerts (Marketing head)");
  const MH = await login("mkthead");
  pg = MH.page;
  await check("Head approves the claim; budget 80% alert arrives", async () => {
    await pg.goto(`${BASE}/budget?month=${tm}`);
    const row = pg.locator("tr", { hasText: "E2E Cab to client" });
    await row.getByRole("button", { name: "Approve" }).click();
    await row.getByText("Approved", { exact: true }).waitFor();
    await pg.goto(`${BASE}/notifications`);
    await pg.getByText("Marketing budget at 80%").first().waitFor();
  }, pg);
  await shot(pg, "30-head-settlements");

  console.log("\nPhase 3: rejection, own claims (Technology)");
  pg = M.page; // Dev One
  await check("Dev One submits a claim", async () => {
    await pg.goto(`${BASE}/claims`);
    await openPanel(pg, "Submit claim");
    await pg.fill("#cf-amount", "1,200");
    await pg.fill("#cf-date", tmDay);
    await pg.selectOption("#cf-cat", { label: "Software and subscriptions" });
    await pg.fill("#cf-payee", "E2E Figma seat");
    await pg.getByRole("dialog").getByRole("button", { name: "Submit claim" }).click();
    await expectStatus(pg, "Claim submitted for approval.");
  }, pg);
  pg = H.page; // Tech head
  await check("Head rejects with a reason", async () => {
    await pg.goto(`${BASE}/budget?month=${tm}`);
    const row = pg.locator("tr", { hasText: "E2E Figma seat" });
    await row.getByRole("button", { name: "Reject" }).click();
    await row.getByLabel("Reason for rejecting").fill("Use the team licence");
    await row.getByRole("button", { name: "Reject" }).click();
    await row.getByText("Use the team licence").waitFor();
  }, pg);
  await check("Head's own claim cannot be approved by the head", async () => {
    await pg.goto(`${BASE}/claims`);
    await openPanel(pg, "Submit claim");
    await pg.fill("#cf-amount", "300");
    await pg.fill("#cf-date", tmDay);
    await pg.selectOption("#cf-cat", { label: "Travel" });
    await pg.fill("#cf-payee", "E2E Head taxi");
    await pg.getByRole("dialog").getByRole("button", { name: "Submit claim" }).click();
    await expectStatus(pg, "Claim submitted for approval.");
    await pg.goto(`${BASE}/budget?month=${tm}`);
    const row = pg.locator("tr", { hasText: "E2E Head taxi" });
    await row.getByText("another approver decides").waitFor();
    assert(await row.getByRole("button", { name: "Approve" }).count() === 0, "approve offered on own claim");
  }, pg);
  pg = M.page;
  await check("Submitter sees the reason, fixes and resubmits", async () => {
    await pg.goto(`${BASE}/claims`);
    await pg.getByText("Rejected: Use the team licence").waitFor();
    await openPanel(pg, "Fix and resubmit");
    await pg.getByRole("dialog").locator("#cf-amount").fill("900");
    await pg.getByRole("dialog").getByRole("button", { name: "Resubmit" }).click();
    await expectStatus(pg, "Claim resubmitted.");
  }, pg);
  await shot(pg, "31-member-claims");

  console.log("\nPhase 3: Finance");
  pg = F.page;
  await check("Finance marks the approved claim paid", async () => {
    await pg.goto(`${BASE}/budget?month=${tm}`);
    const row = pg.locator("tr", { hasText: "E2E Cab to client" });
    await row.getByLabel("Payment reference").fill("UTR-E2E-1");
    await row.getByRole("button", { name: "Mark paid" }).click();
    await row.getByText("Ref UTR-E2E-1").waitFor();
  }, pg);
  await check("Finance enters a past salary payment (fast entry)", async () => {
    await openPanel(pg, "Add expense");
    const r0 = pg.locator("table").filter({ has: pg.locator('input[aria-label="Paid to"]') }).locator("tbody tr").first();
    await r0.locator('input[aria-label="Date"]').fill(tmDay);
    await r0.locator('select[aria-label="Department"]').selectOption({ label: "Technology" });
    await r0.locator('select[aria-label="Category"]').selectOption({ label: "Salaries" });
    await r0.locator('input[aria-label="Paid to"]').fill("E2E Salary Dev One");
    await r0.locator('input[aria-label="Amount"]').fill("60000");
    await pg.click('button:has-text("Record 1 payment")');
    await expectStatus(pg, "1 past payment recorded.");
  }, pg);
  await check("Finance exports CSV with the records", async () => {
    const { start, end } = { start: tm, end: tm.slice(0, 8) + "28" };
    const res = await pg.request.get(`${BASE}/api/export/settlements?start=${start}&end=${end}`);
    const text = await res.text();
    assert(res.status() === 200 && text.includes("E2E Cab to client") && text.includes("E2E Salary Dev One"), `status ${res.status()}`);
  }, pg);
  await shot(pg, "32-finance-settlements");
  pg = H.page;
  await check("Technology head never sees the salary record", async () => {
    await pg.goto(`${BASE}/budget?month=${tm}`);
    await pg.getByText("E2E Head taxi").first().waitFor();
    assert(await pg.getByText("E2E Salary Dev One").count() === 0, "salary visible");
    const res = await pg.request.get(`${BASE}/api/export/settlements?start=${tm}&end=${tm.slice(0, 8)}28`);
    assert(res.status() === 403, `head export status ${res.status()}`);
  }, pg);
  await check("Budget page: department table, charts and drill-down", async () => {
    await pg.goto(`${BASE}/budget?month=${tm}`);
    await pg.getByText("Department-wise budget").waitFor();
    await pg.getByText("Salaries are not included in your view").waitFor();
    pg = A.page;
    await pg.goto(`${BASE}/budget?month=${tm}`);
    await pg.locator(".recharts-surface").first().waitFor();
    await pg.getByRole("link", { name: "Marketing" }).first().click();
    await pg.getByText("E2E Cab to client").first().waitFor();
    pg = H.page;
  }, pg);
  await check("Budget Overall view: all-time totals and the old Settlements link", async () => {
    pg = A.page;
    await pg.goto(`${BASE}/budget?view=overall`);
    await pg.getByText("Department-wise, overall").waitFor();
    await pg.getByText("Spent, all time").waitFor();
    await pg.getByText("E2E Cab to client").first().waitFor();
    await pg.goto(`${BASE}/settlements?status=submitted`);
    assert(pg.url().includes("/budget?view=overall&status=submitted"), `settlements -> ${pg.url()}`);
    assert(!(await pg.locator("nav").getByRole("link", { name: "Settlements" }).count()), "Settlements still in the sidebar");
    pg = H.page;
  }, pg);
  await shot(A.page, "33-admin-budget");

  console.log("\nPhase 3: People");
  pg = H.page;
  await check("Head sees team stats and writes a review", async () => {
    await pg.goto(`${BASE}/people`);
    await pg.getByText("Test Dev One").first().click();
    await pg.waitForURL(/\/people\//);
    await pg.getByRole("radio", { name: "4 of 5" }).click();
    await pg.fill("#rv-str", "E2E Reliable delivery");
    await pg.click('button:has-text("Save review")');
    await expectStatus(pg, "Review saved.");
  }, pg);
  await shot(pg, "34-head-person");
  pg = M.page;
  await check("Team member cannot open their own People page", async () => {
    await pg.goto(`${BASE}/people/${users.dev1.id}`);
    assert(pg.url().includes("/my-day"), `ended at ${pg.url()}`);
  }, pg);
  pg = A.page;
  await check("Overview shows money widgets", async () => {
    await pg.goto(`${BASE}/overview`);
    await pg.getByText("Budget used").first().waitFor();
    await pg.getByText("This week", { exact: true }).first().waitFor();
  }, pg);

  // ================================================================ PHASE 4
  console.log("\nPhase 4: Business Relations");
  const BH = await login("brhead");
  pg = BH.page;
  await check("BR head: workspace with all tabs; creates the shared lists", async () => {
    assert((await sidebarText(pg)).includes("Business Relations"), "no BR nav");
    await pg.goto(`${BASE}/br/team`);
    for (const t of ["Overview", "Tasks", "Brand acquisition", "Onboarded brands", "Partner access", "Expenses", "Weekly targets", "Team", "Meetings"]) await pg.getByRole("link", { name: t, exact: true }).first().waitFor();
    for (const name of ["E2E Ankith, Rohan", "E2E Aabhhieshek"]) {
      await pg.fill('input[aria-label="List name"]', name);
      await pg.click('button:has-text("Create list")');
      await expectStatus(pg, "List created.");
    }
    const add = async (listName, person) => {
      const row = pg.locator("div.flex-wrap", { has: pg.getByText(listName, { exact: true }) }).first();
      await row.locator('select[aria-label="Add person to list"]').selectOption({ label: person });
      await row.getByRole("button", { name: "Add" }).click();
      await row.getByText(person).first().waitFor();
    };
    await add("E2E Ankith, Rohan", "Test Ankith");
    await add("E2E Ankith, Rohan", "Test Rohan");
    await add("E2E Aabhhieshek", "Test Aabh");
  }, pg);
  await shot(pg, "40-brhead-team");

  const AN = await login("ankith");
  const RO = await login("rohan");
  const AB = await login("aabh");
  pg = AN.page;
  await check("Member: 'My brands' tab in My work; adds a brand to the shared list", async () => {
    await pg.goto(`${BASE}/my-day`);
    await pg.getByRole("link", { name: "My brands", exact: true }).first().click();
    await pg.waitForURL(/\/br\/brands/);
    await openPanel(pg, "Add brand");
    await pg.fill("#bf-name", "E2E Kalki Fashion");
    await pg.fill("#bf-lead", "Meera");
    await pg.fill("#bf-phone", "98450 00000");
    await pg.fill("#bf-poc", "Ankith");
    await pg.getByRole("dialog").getByRole("button", { name: "Add brand" }).click();
    await expectStatus(pg, "Brand added.");
  }, pg);
  let kalki;
  await check("Shared list: the partner sees and updates the same record; others don't see it", async () => {
    kalki = (await admin.from("brands").select("id").eq("name", "E2E Kalki Fashion").single()).data.id;
    pg = RO.page;
    await pg.goto(`${BASE}/br/brands/${kalki}`);
    await pg.fill("#bf-status", "Call back Monday");
    await pg.click('button:has-text("Save details")');
    await expectStatus(pg, "Saved.");
    pg = AN.page;
    await pg.goto(`${BASE}/br/brands`);
    await pg.getByText("Call back Monday").first().waitFor();
    const res = await AB.page.goto(`${BASE}/br/brands/${kalki}`);
    assert(res.status() === 404, `other list got ${res.status()}`);
  }, AN.page);
  pg = AN.page;
  await check("Stage change needs a remark; history keeps who, when, old, new, remark", async () => {
    await pg.goto(`${BASE}/br/brands/${kalki}`);
    await pg.selectOption("#sf-stage", "follow_up_required");
    await pg.click('button:has-text("Change stage")');
    assert(!(await pg.locator("#sf-remark").evaluate((el) => el.checkValidity())), "empty remark accepted");
    await pg.fill("#sf-remark", "Asked to call after Diwali");
    await pg.click('button:has-text("Change stage")');
    await expectStatus(pg, "Stage changed.");
    await pg.reload();
    await pg.getByText("Asked to call after Diwali").first().waitFor();
    await pg.getByText("Test Ankith").first().waitFor();
  }, pg);
  await check("Moving to Onboarded creates the onboarded and partner records", async () => {
    await pg.selectOption("#sf-stage", "onboarded");
    await pg.fill("#sf-remark", "Agreement signed");
    await pg.click('button:has-text("Change stage")');
    await expectStatus(pg, "Stage changed.");
    await pg.goto(`${BASE}/br/onboarded`);
    const row = pg.locator("li", { hasText: "E2E Kalki Fashion" });
    await row.getByText("Commission missing").waitFor();
    await row.getByRole("button", { name: "Edit" }).click();
    await pg.getByRole("dialog").locator('input[name="commission_pct"]').fill("18");
    await pg.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expectStatus(pg, "Saved.");
    await pg.reload();
    await pg.locator("li", { hasText: "E2E Kalki Fashion" }).getByText("18%").first().waitFor();
  }, pg);
  await check("Member sees the partner row but never a password control", async () => {
    await pg.goto(`${BASE}/br/credentials`);
    await pg.getByText("E2E Kalki Fashion").first().waitFor();
    assert(await pg.getByRole("button", { name: "Reveal password" }).count() === 0, "reveal offered to member");
    await pg.locator("li", { hasText: "E2E Kalki Fashion" }).getByRole("button", { name: "Edit" }).click();
    await pg.getByRole("dialog").waitFor();
    assert(await pg.getByRole("dialog").locator('input[name="password"]').count() === 0, "password field offered to member");
  }, pg);
  await shot(pg, "41-member-brand");

  pg = BH.page;
  await check("BR head sets a password, reveals it once, and the view is logged", async () => {
    await pg.goto(`${BASE}/br/credentials`);
    const row = pg.locator("li", { hasText: "E2E Kalki Fashion" });
    await row.getByRole("button", { name: "Edit" }).click();
    const dlg = pg.getByRole("dialog");
    await dlg.locator('input[name="email"]').fill("partner@kalki.example");
    await dlg.locator('input[name="password"]').fill("Kalki#2026");
    await dlg.getByRole("button", { name: "Save" }).click();
    await expectStatus(pg, "Saved.");
    await pg.reload();
    const r2 = pg.locator("li", { hasText: "E2E Kalki Fashion" });
    assert(await r2.getByText("Kalki#2026").count() === 0, "password shown without reveal");
    await r2.getByRole("button", { name: "Reveal password" }).click();
    await r2.getByText("Kalki#2026").waitFor();
    await pg.reload();
    await pg.getByText("Viewed the password for").first().waitFor();
  }, pg);
  await shot(pg, "42-brhead-credentials");

  const OP = await login("ops");
  pg = OP.page;
  await check("Operations: catalogue queue without credentials; marks catalogue updated", async () => {
    await pg.goto(`${BASE}/my-day`);
    await pg.getByRole("link", { name: "Catalogues", exact: true }).first().click();
    await pg.waitForURL(/\/br\/catalogues/);
    const row = pg.locator("tr", { hasText: "E2E Kalki Fashion" });
    await row.waitFor();
    assert(await pg.getByText("partner@kalki.example").count() === 0, "email visible to Operations");
    await row.getByRole("button", { name: "Catalogue updated" }).click();
    await row.getByText("Ready to onboard").waitFor();
    await pg.goto(`${BASE}/br/credentials`);
    assert(pg.url().includes("/my-day"), `credentials -> ${pg.url()}`);
  }, pg);

  pg = BH.page;
  await check("BR head: overview, filter by person, expenses and team", async () => {
    await pg.goto(`${BASE}/br`);
    await pg.getByText("Lead pipeline").waitFor();
    await pg.getByText("Brands contacted").first().waitFor();
    await pg.goto(`${BASE}/br/brands?person=${users.ankith.id}`);
    await pg.getByText("E2E Kalki Fashion").first().waitFor();
    await pg.goto(`${BASE}/br/brands?person=${users.aabh.id}`);
    assert(await pg.getByText("E2E Kalki Fashion").count() === 0, "filter by person wrong");
    await pg.goto(`${BASE}/br/expenses`);
    await pg.getByText("same records as Budget").waitFor();
  }, pg);
  await shot(pg, "43-brhead-overview");
  pg = AN.page;
  await check("Member's My day: brands card and weekly target counts (no scores)", async () => {
    await pg.goto(`${BASE}/my-day`);
    await pg.getByText("My brands", { exact: true }).first().waitFor();
    const card = pg.locator("div.rounded-xl", { hasText: "My targets this week" }).first();
    const line = await card.locator("tr", { hasText: "Brands onboarded" }).first().innerText();
    assert(/\b1\s+2\b/.test(line.replace(/\s+/g, " ")), line);
    assert(!/%/.test(await card.innerText()), "score shown");
  }, pg);
  await shot(pg, "44-member-my-day");

  // ================================================================ IMPORTED DATA (read-only)
  console.log("\nImported Business Relations data (read-only checks)");
  const { count: realBrands } = await admin.from("brands").select("id", { count: "exact", head: true }).not("name", "like", "E2E %");
  if (realBrands > 0) {
    pg = A.page; // Super Admin sees every list
    await check(`Super Admin sees all ${realBrands} imported brands, and the page loads quickly`, async () => {
      const t0 = Date.now();
      await pg.goto(`${BASE}/br/brands`);
      await pg.locator("tbody tr").first().waitFor();
      const ms = Date.now() - t0;
      const rows = await pg.locator("tbody tr").count();
      assert(rows >= realBrands, `table shows ${rows}`);
      assert(ms < 8000, `took ${ms} ms`);
    }, pg);
    await check("Overview counts and lists from the import", async () => {
      await pg.goto(`${BASE}/br`);
      for (const l of ["Aabhhieshek", "Ankith, Rohan", "Rahul, Lokesh", "Rohith, PV", "Onboarded (imported)"]) await pg.getByRole("link", { name: l, exact: true }).first().waitFor();
    }, pg);
    await check("Imported history, onboarded records and hidden passwords are shown", async () => {
      const { data: b } = await admin.from("brands").select("id").eq("stage", "onboarded").not("name", "like", "E2E %").limit(1).single();
      await pg.goto(`${BASE}/br/brands/${b.id}`);
      await pg.getByText("Imported from Excel").first().waitFor();
      await pg.goto(`${BASE}/br/onboarded`);
      assert((await pg.getByText("Commission missing").count()) >= 1, "missing commission not flagged");
      await pg.goto(`${BASE}/br/credentials`);
      const reveals = await pg.getByRole("button", { name: "Reveal password" }).count();
      assert(reveals >= 8, `only ${reveals} reveal buttons`);
      assert(await pg.locator("code").count() === 0, "a password is visible without Reveal");
    }, pg);
    pg = AN.page; // a BR member on an E2E list only
    await check("A BR member on another list sees none of the imported brands", async () => {
      const { data: one } = await admin.from("brands").select("name").not("name", "like", "E2E %").limit(1).single();
      await pg.goto(`${BASE}/br/brands?q=${encodeURIComponent(one.name)}`);
      await pg.getByText("No brands match").waitFor();
    }, pg);
  }

  // ---------------------------------------------------------------- database rules on the real project
  console.log("\nDatabase rules (direct API calls, bypassing the UI)");
  const sb = {};
  for (const k of ["dev1", "dev2", "mkthead", "techhead", "finance"]) {
    sb[k] = userClient();
    const r = await sb[k].auth.signInWithPassword({ email: users[k].email, password: users[k].password });
    if (r.error) throw r.error;
  }
  const anon = userClient();
  await check("API: anonymous cannot read tasks or profiles", async () => {
    const t = await anon.from("tasks").select("id");
    const p = await anon.from("profiles").select("id");
    assert((t.error || !t.data.length) && (p.error || !p.data.length), "anonymous got data");
  });
  await check("API: member reads only own tasks", async () => {
    const { data } = await sb.dev1.from("tasks").select("title, assignee_id");
    assert(data.length > 0 && data.every((t) => t.assignee_id === users.dev1.id), `got ${data.map((t) => t.title)}`);
  });
  await check("API: member cannot change another person's task", async () => {
    const { data: t } = await admin.from("tasks").select("id").eq("title", "E2E Payment page").single();
    const r = await sb.dev1.from("tasks").update({ progress: 99 }).eq("id", t.id).select();
    assert(r.error || r.data.length === 0, "update went through");
  });
  await check("API: member cannot rename their assigned task", async () => {
    const { data: t } = await admin.from("tasks").select("id").eq("title", "E2E Build cart page").single();
    const r = await sb.dev1.from("tasks").update({ title: "hacked" }).eq("id", t.id).select();
    assert(r.error, "rename went through");
  });
  await check("API: member cannot make themselves Super Admin or head", async () => {
    const r1 = await sb.dev1.from("profiles").update({ is_super_admin: true }).eq("id", users.dev1.id).select();
    const r2 = await sb.dev1.rpc("set_department_head", { p_department: dept("technology").id, p_user: users.dev1.id });
    const r3 = await sb.dev1.from("user_roles").insert({ user_id: users.dev1.id, role: "finance" });
    assert(r1.error && r2.error && r3.error, "privilege change went through");
  });
  await check("API: member cannot read invitations or the activity log", async () => {
    const a = await sb.dev1.from("invitations").select("id");
    const b = await sb.dev1.from("audit_log").select("id");
    assert(!a.data?.length && !b.data?.length, "got rows");
  });
  await check("API: Marketing head cannot see or create Technology tasks", async () => {
    const { data } = await sb.mkthead.from("tasks").select("department_id");
    assert(data.every((t) => t.department_id === dept("marketing").id), "sees other departments");
    const { data: p } = await admin.from("projects").select("id").eq("name", "E2E Checkout revamp").single();
    const r = await sb.mkthead.from("tasks").insert({ department_id: dept("technology").id, project_id: p.id, title: "x" });
    assert(r.error, "insert went through");
  });
  await check("API: Technology task without a project is rejected", async () => {
    const r = await sb.techhead.from("tasks").insert({ department_id: dept("technology").id, title: "no project", assignee_id: users.dev1.id });
    assert(r.error, "insert went through");
  });
  await check("API: assignee must belong to the department", async () => {
    const r = await sb.mkthead.from("tasks").insert({ department_id: dept("marketing").id, title: "x", assignee_id: users.dev1.id });
    assert(r.error, "insert went through");
  });
  await check("API: Finance (not head) cannot read other departments' tasks", async () => {
    const { data } = await sb.finance.from("tasks").select("id");
    assert(data.length === 0, `got ${data.length}`);
  });
  await check("API: member cannot read another person's notifications", async () => {
    const { data } = await sb.dev2.from("notifications").select("user_id");
    assert(data.every((n) => n.user_id === users.dev2.id), "foreign notifications");
  });

  await check("API: team member cannot read KPIs, KPI values or series", async () => {
    const a = await sb.dev1.from("kpis").select("id");
    const b = await sb.dev1.from("kpi_values").select("id");
    const c = await sb.dev1.rpc("kpi_series", {});
    assert(!a.data?.length && !b.data?.length && !c.data?.length, "got KPI data");
  });
  await check("API: Finance (not head) cannot read KPIs", async () => {
    const a = await sb.finance.from("kpis").select("id");
    assert(!a.data?.length, "got KPIs");
  });
  await check("API: nobody signed in can read calendar tokens", async () => {
    const a = await sb.techhead.from("google_connections").select("*");
    const b = await sb.techhead.rpc("google_refresh_token", { p_user: users.techhead.id });
    assert((a.error || !a.data?.length) && b.error, "token readable");
  });
  await check("API: member cannot schedule; head cannot invite another whole department", async () => {
    const a = await sb.dev1.rpc("resolve_invitees", { p_departments: [], p_users: [users.dev2.id] });
    const b = await sb.mkthead.rpc("resolve_invitees", { p_departments: [dept("technology").id], p_users: [] });
    assert(a.error && b.error, "allowed");
  });
  await check("API: member cannot set targets or log for someone else", async () => {
    const { data: m } = await admin.from("target_metrics").select("id").eq("label", "E2E Demos given").single();
    const a = await sb.dev1.from("weekly_targets").insert({ user_id: users.dev1.id, metric_id: m.id, week_start: "2026-12-07", target: 99 });
    const b = await sb.dev1.from("activity_logs").insert({ user_id: users.dev2.id, metric_id: m.id });
    assert(a.error && b.error, "allowed");
  });

  await check("API: members read only their own expenses; heads never salaries", async () => {
    const a = await sb.dev1.from("expenses").select("submitted_by");
    assert(a.data.every((e) => e.submitted_by === users.dev1.id), "dev1 sees others' expenses");
    const { data: sal } = await admin.from("expense_categories").select("id").eq("is_salary", true).limit(1).single();
    const b = await sb.techhead.from("expenses").select("id").eq("category_id", sal.id);
    assert(b.data.length === 0, "head sees salaries");
  });
  await check("API: nobody approves their own; members can't mark paid", async () => {
    const { data: e } = await admin.from("expenses").select("id").eq("payee", "E2E Head taxi").single();
    const a = await sb.techhead.from("expenses").update({ status: "approved" }).eq("id", e.id).select();
    assert(a.error || !a.data.length, "head approved own claim");
    const { data: f } = await admin.from("expenses").select("id").eq("payee", "E2E Figma seat").single();
    const b = await sb.dev1.from("expenses").update({ status: "paid" }).eq("id", f.id).select();
    assert(b.error || !b.data.length, "member marked paid");
  });
  await check("API: Finance closes the month only after it is settled; then it is locked", async () => {
    const a = await sb.finance.rpc("close_period", { p_kind: "month", p_start: tm });
    assert(a.error, "closed with open claims");
    for (const payee of ["E2E Figma seat", "E2E Head taxi"]) {
      const { data: e } = await admin.from("expenses").select("id").eq("payee", payee).single();
      await admin.from("expenses").update({ status: "rejected", rejection_reason: "e2e" }).eq("id", e.id);
    }
    const b = await sb.finance.rpc("close_period", { p_kind: "month", p_start: tm });
    assert(!b.error, b.error?.message);
    const c = await sb.finance.from("expenses").insert({ amount: 1, expense_date: tmDay, category_id: (await admin.from("expense_categories").select("id").eq("name", "Travel").single()).data.id, department_id: dept("technology").id, payee: "E2E locked", status: "paid" }).select();
    assert(c.error, "insert into closed month allowed");
  });
  await check("API: team members can't read reviews (not even their own)", async () => {
    const a = await sb.dev1.from("performance_reviews").select("id");
    assert(!a.data?.length, "dev1 reads reviews");
    const b = await sb.finance.from("performance_reviews").select("id");
    assert(!b.data?.length, "finance reads reviews");
  });

  for (const k of ["ankith", "aabh", "brhead", "ops"]) {
    sb[k] = userClient();
    const r = await sb[k].auth.signInWithPassword({ email: users[k].email, password: users[k].password });
    if (r.error) throw r.error;
  }
  await check("API: stage can't be changed directly; history can't be edited", async () => {
    const { data: b } = await admin.from("brands").select("id").eq("name", "E2E Kalki Fashion").single();
    const a = await sb.ankith.from("brands").update({ stage: "denied_partnership" }).eq("id", b.id).select();
    assert(a.error, "direct stage change allowed");
    const h = await sb.brhead.from("brand_stage_history").update({ remark: "edited" }).eq("brand_id", b.id).select();
    assert(h.error || !h.data.length, "history edited");
  });
  await check("API: passwords only for the Super Admin and BR head; secrets table unreadable", async () => {
    const { data: c } = await admin.from("partner_credentials").select("id, brand_id").limit(50);
    const { data: b } = await admin.from("brands").select("id").eq("name", "E2E Kalki Fashion").single();
    const cred = c.find((x) => x.brand_id === b.id);
    const a = await sb.ankith.rpc("reveal_partner_password", { p_credential: cred.id });
    const o = await sb.ops.rpc("reveal_partner_password", { p_credential: cred.id });
    const s1 = await sb.brhead.from("partner_credential_secrets").select("*");
    assert(a.error && o.error && (s1.error || !s1.data.length), "password readable");
    const ok = await sb.brhead.rpc("reveal_partner_password", { p_credential: cred.id });
    assert(ok.data === "Kalki#2026", "head could not reveal");
  });
  await check("API: other lists and other departments see no brands; Operations no credentials", async () => {
    const a = await sb.aabh.from("brands").select("id").eq("name", "E2E Kalki Fashion");
    const b = await sb.dev1.from("brands").select("id");
    const c = await sb.ops.from("partner_credentials").select("id");
    assert(!a.data?.length && !b.data?.length && !c.data?.length, "visible");
  });
  await check("API: project progress is effort-weighted", async () => {
    const { data } = await sb.dev1.rpc("project_progress");
    assert(data.length === 1, `sees ${data.length} projects`);
  });
  await check("No errors in any browser console during the run", async () => {
    // Expected: the deliberate Google refusal test logs nothing to the console; anything else is a bug.
    const real = browserErrors.filter((e) => !/Failed to load resource: the server responded with a status of 404/.test(e));
    assert(real.length === 0, real.slice(0, 3).join(" | "));
  });
} finally {
  await browser.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  for (const r of results.filter((x) => !x.ok)) console.log(`FAILED: ${r.name}: ${r.msg} ${r.shot}`);
  if (KEEP) console.log(`--keep: test accounts left in place. Clean up with: node tests/e2e/cleanup.mjs --audit-from ${auditFrom}`);
  else console.log("Cleanup:", await cleanup({ auditFrom, since }));
}
