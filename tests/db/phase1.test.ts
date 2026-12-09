// Phase 1 permission matrix: each role can do what the brief allows and nothing more.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"tech" | "mkt" | "ops" | "fin" | "br", string>;
const u = {} as Record<
  "admin" | "techHead" | "dev" | "dev2" | "mktHead" | "mktMember" | "finHead" | "finClerk" | "opsMember" | "gone",
  string
>;
const p = {} as Record<"p1" | "p2", string>;
let devTask: string;
let dev2Task: string;
let mktTask: string;

async function denied(fn: () => Promise<unknown>) {
  let err: unknown;
  try {
    const r = await fn();
    // An RLS-filtered update/delete affects zero rows instead of throwing.
    if (typeof r === "number") return expect(r).toBe(0);
    if (Array.isArray(r)) return expect(r).toHaveLength(0);
  } catch (e) {
    err = e;
  }
  expect(err, "expected the database to refuse").toBeTruthy();
}

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  d.mkt = await createDepartment(db, "Marketing");
  d.ops = await createDepartment(db, "Operations");
  d.fin = await createDepartment(db, "Finance");
  d.br = await createDepartment(db, "Business Relations", { kind: "business_relations" });

  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: d.tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  u.dev2 = await createUser(db, { email: "dev2@snazzl.in", department: d.tech });
  u.mktHead = await createUser(db, { email: "mh@snazzl.in", department: d.mkt, head: true });
  u.mktMember = await createUser(db, { email: "mm@snazzl.in", department: d.mkt });
  u.finHead = await createUser(db, { email: "fh@snazzl.in", department: d.fin, head: true, finance: true });
  u.finClerk = await createUser(db, { email: "fc@snazzl.in", department: d.fin, finance: true });
  u.opsMember = await createUser(db, { email: "om@snazzl.in", department: d.ops });
  u.gone = await createUser(db, { email: "gone@snazzl.in", department: d.tech });
  await asOwner(db, `update profiles set active = false where id = $1`, [u.gone]);

  const th = as(db, u.techHead);
  p.p1 = (await th.rows<{ id: string }>(
    `insert into projects (department_id, name) values ($1, 'Checkout revamp') returning id`, [d.tech]))[0].id;
  p.p2 = (await th.rows<{ id: string }>(
    `insert into projects (department_id, name) values ($1, 'Search') returning id`, [d.tech]))[0].id;

  devTask = (await th.rows<{ id: string }>(
    `insert into tasks (department_id, project_id, title, assignee_id, effort) values ($1, $2, 'Build cart', $3, 'L')
     returning id`, [d.tech, p.p1, u.dev]))[0].id;
  dev2Task = (await th.rows<{ id: string }>(
    `insert into tasks (department_id, project_id, title, assignee_id, effort, status) values ($1, $2, 'Payment page', $3, 'S', 'done')
     returning id`, [d.tech, p.p1, u.dev2]))[0].id;
  await th.rows(`insert into tasks (department_id, project_id, title, assignee_id) values ($1, $2, 'Index', $3)`,
    [d.tech, p.p2, u.dev2]);
  mktTask = (await as(db, u.mktHead).rows<{ id: string }>(
    `insert into tasks (department_id, title, assignee_id) values ($1, 'Diwali campaign', $2) returning id`,
    [d.mkt, u.mktMember]))[0].id;
});

describe("sign-in rules", () => {
  it("creates profile, membership, head flag and roles from the invitation", async () => {
    const rows = await asOwner(db,
      `select m.is_head, (select count(*) from user_roles r where r.user_id = m.user_id)::int as roles
       from department_members m where m.user_id = $1`, [u.finHead]);
    expect(rows).toEqual([{ is_head: true, roles: 1 }]);
  });

  it("before-user-created hook rejects other domains and uninvited people", async () => {
    const hook = async (email: string) =>
      (await asOwner<{ r: { error?: unknown } }>(db,
        `select public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', $1::text))) r`,
        [email]))[0].r;
    expect((await hook("someone@gmail.com")).error).toBeTruthy();
    expect((await hook("stranger@snazzl.in")).error).toBeTruthy();
    expect((await hook("DEV@snazzl.in")).error).toBeUndefined();
  });

  it("the database refuses uninvited or other-domain accounts even without the auth hook", async () => {
    await denied(() => asOwner(db, `insert into auth.users (email) values ('stranger@snazzl.in')`));
    await asOwner(db, `insert into invitations (email) values ('friend@gmail.com')`);
    await denied(() => asOwner(db, `insert into auth.users (email) values ('friend@gmail.com')`));
    await asOwner(db, `delete from invitations where email = 'friend@gmail.com'`);
    expect(await asOwner(db, `select id from profiles where email in ('stranger@snazzl.in', 'friend@gmail.com')`)).toHaveLength(0);
  });

  it("invitations are unique by lower-case email and can be upserted", async () => {
    const admin = as(db, u.admin);
    await admin.rows(`insert into invitations (email, full_name) values ('later@snazzl.in', 'A')
                      on conflict (email) do update set full_name = excluded.full_name`);
    await admin.rows(`insert into invitations (email, full_name) values ('later@snazzl.in', 'B')
                      on conflict (email) do update set full_name = excluded.full_name`);
    expect(await admin.rows(`select full_name from invitations where email = 'later@snazzl.in'`)).toEqual([{ full_name: "B" }]);
    await denied(() => admin.rows(`insert into invitations (email) values ('Mixed@Snazzl.in')`));
    await admin.rows(`delete from invitations where email = 'later@snazzl.in'`);
  });

  it("signed-in users cannot call the hook or internal functions", async () => {
    await denied(() => as(db, u.dev).rows(`select public.hook_before_user_created('{}'::jsonb)`));
    await denied(() => as(db, u.admin).rows(`select public.notify_overdue_tasks()`));
    await denied(() => as(db, u.dev).rows(`select public.notify($1, 'x', 'x', 'x', null)`, [u.dev]));
  });
});

describe("anonymous and deactivated users", () => {
  it("anonymous visitors cannot read anything", async () => {
    for (const t of ["departments", "profiles", "tasks", "projects", "invitations", "audit_log"]) {
      await denied(() => as(db, null).rows(`select * from ${t}`));
    }
  });

  it("a deactivated user sees nothing", async () => {
    const g = as(db, u.gone);
    expect(await g.rows(`select * from departments`)).toHaveLength(0);
    expect(await g.rows(`select * from tasks`)).toHaveLength(0);
    expect(await g.rows(`select * from projects`)).toHaveLength(0);
  });
});

describe("departments and people", () => {
  it("everyone active can see departments; only Super Admin can add or rename", async () => {
    expect(await as(db, u.dev).rows(`select * from departments`)).toHaveLength(5);
    await denied(() => as(db, u.techHead).rows(`insert into departments (name, slug) values ('Legal', 'legal')`));
    await denied(() => as(db, u.mktHead).affected(`update departments set name = 'Growth' where id = $1`, [d.mkt]));
    expect(await as(db, u.admin).affected(`update departments set name = 'Growth Marketing' where id = $1`, [d.mkt])).toBe(1);
    await as(db, u.admin).affected(`update departments set name = 'Marketing' where id = $1`, [d.mkt]);
  });

  it("a team member cannot grant themselves power", async () => {
    const dev = as(db, u.dev);
    await denied(() => dev.affected(`update profiles set is_super_admin = true where id = $1`, [u.dev]));
    await denied(() => dev.rows(`insert into user_roles (user_id, role) values ($1, 'finance')`, [u.dev]));
    await denied(() => dev.rows(`insert into department_members (user_id, department_id, is_head) values ($1, $2, true)`, [u.dev, d.mkt]));
    await denied(() => dev.affected(`update department_members set is_head = true where user_id = $1`, [u.dev]));
    await denied(() => dev.rows(`select public.set_department_head($1, $2)`, [d.tech, u.dev]));
    await denied(() => dev.rows(`insert into invitations (email) values ('friend@snazzl.in') returning id`));
    expect(await dev.rows(`select * from invitations`)).toHaveLength(0);
  });

  it("users can rename themselves but not others", async () => {
    expect(await as(db, u.dev).affected(`update profiles set full_name = 'Dev One' where id = $1`, [u.dev])).toBe(1);
    expect(await as(db, u.dev).affected(`update profiles set full_name = 'Hacked' where id = $1`, [u.dev2])).toBe(0);
  });

  it("roles are visible only to their owner and the Super Admin", async () => {
    expect(await as(db, u.dev).rows(`select * from user_roles`)).toHaveLength(0);
    expect(await as(db, u.finClerk).rows(`select * from user_roles`)).toHaveLength(1);
    expect(await as(db, u.admin).rows(`select * from user_roles`)).toHaveLength(2);
  });

  it("Super Admin makes heads; a department can have several, and removing one keeps the others", async () => {
    const admin = as(db, u.admin);
    const heads = async () => (await asOwner<{ user_id: string }>(db,
      `select user_id from department_members where department_id = $1 and is_head order by user_id`, [d.ops])).map((r) => r.user_id).sort();
    await admin.rows(`select public.set_department_head($1, $2)`, [d.ops, u.opsMember]);
    expect(await heads()).toEqual([u.opsMember]);
    await admin.rows(`select public.set_department_head($1, $2)`, [d.ops, u.admin]);
    expect(await heads()).toEqual([u.opsMember, u.admin].sort());
    await denied(() => as(db, u.opsMember).rows(`select public.set_department_head($1, $2)`, [d.ops, u.opsMember]));
    await denied(() => as(db, u.opsMember).rows(`select public.remove_department_head($1, $2)`, [d.ops, u.admin]));
    await admin.rows(`select public.remove_department_head($1, $2)`, [d.ops, u.admin]);
    expect(await heads()).toEqual([u.opsMember]);
    // The removed head is still a member of the department.
    expect(await asOwner(db, `select 1 from department_members where department_id = $1 and user_id = $2`, [d.ops, u.admin])).toHaveLength(1);
    await admin.rows(`select public.remove_department_head($1, $2)`, [d.ops, u.opsMember]);
    await asOwner(db, `delete from department_members where department_id = $1 and user_id = $2`, [d.ops, u.admin]);
  });

  it("the last Super Admin cannot be removed", async () => {
    await denied(() => as(db, u.admin).affected(`update profiles set is_super_admin = false where id = $1`, [u.admin]));
  });

  it("only the Super Admin reads the audit log, and nobody writes it directly", async () => {
    expect((await as(db, u.admin).rows(`select * from audit_log`)).length).toBeGreaterThan(0);
    expect(await as(db, u.techHead).rows(`select * from audit_log`)).toHaveLength(0);
    await denied(() => as(db, u.admin).rows(`insert into audit_log (action, table_name) values ('x', 'y')`));
  });
});

describe("projects", () => {
  it("only the Technology head and Super Admin create projects", async () => {
    await denied(() => as(db, u.dev).rows(`insert into projects (department_id, name) values ($1, 'X')`, [d.tech]));
    await denied(() => as(db, u.mktHead).rows(`insert into projects (department_id, name) values ($1, 'X')`, [d.tech]));
    await denied(() => as(db, u.admin).rows(`insert into projects (department_id, name) values ($1, 'X')`, [d.mkt]));
    const r = await as(db, u.admin).rows(
      `insert into projects (department_id, name) values ($1, 'Admin project') returning id`, [d.tech]);
    expect(r).toHaveLength(1);
  });

  it("members see only projects they work on", async () => {
    const names = async (id: string) =>
      (await as(db, id).rows<{ name: string }>(`select name from projects order by name`)).map((r) => r.name);
    expect(await names(u.dev)).toEqual(["Checkout revamp"]);
    expect(await names(u.dev2)).toEqual(["Checkout revamp", "Search"]);
    expect(await names(u.mktMember)).toEqual([]);
    expect(await names(u.mktHead)).toEqual([]);
    expect((await names(u.techHead)).length).toBe(3);
  });

  it("progress is weighted by effort and visible only for viewable projects", async () => {
    // Build cart (L=3, 0%) + Payment page (S=1, done=100%) -> 100/4 = 25%
    const rows = await as(db, u.dev).rows<{ project_id: string; progress: string }>(
      `select project_id, progress from project_progress()`);
    expect(rows).toHaveLength(1);
    expect(rows[0].project_id).toBe(p.p1);
    expect(Number(rows[0].progress)).toBe(25);
    expect(await as(db, u.mktMember).rows(`select * from project_progress()`)).toHaveLength(0);
  });
});

describe("tasks", () => {
  it("Technology tasks require a project of the same department", async () => {
    const th = as(db, u.techHead);
    await denied(() => th.rows(`insert into tasks (department_id, title, assignee_id) values ($1, 'No project', $2)`, [d.tech, u.dev]));
    await denied(() => as(db, u.mktHead).rows(
      `insert into tasks (department_id, project_id, title) values ($1, $2, 'Wrong dept')`, [d.mkt, p.p1]));
  });

  it("the assignee must belong to the department", async () => {
    await denied(() => as(db, u.techHead).rows(
      `insert into tasks (department_id, project_id, title, assignee_id) values ($1, $2, 'X', $3)`, [d.tech, p.p1, u.mktMember]));
  });

  it("heads cannot assign in other departments", async () => {
    await denied(() => as(db, u.mktHead).rows(
      `insert into tasks (department_id, project_id, title, assignee_id) values ($1, $2, 'X', $3)`, [d.tech, p.p1, u.dev]));
  });

  it("assignment notifies the assignee", async () => {
    const n = await as(db, u.dev).rows<{ kind: string }>(`select kind from notifications`);
    expect(n.map((x) => x.kind)).toContain("task_assigned");
  });

  it("team members see only their own tasks; heads see their department", async () => {
    const titles = async (id: string) =>
      (await as(db, id).rows<{ title: string }>(`select title from tasks order by title`)).map((r) => r.title);
    expect(await titles(u.dev)).toEqual(["Build cart"]);
    expect(await titles(u.mktMember)).toEqual(["Diwali campaign"]);
    expect(await titles(u.mktHead)).toEqual(["Diwali campaign"]);
    expect(await titles(u.finClerk)).toEqual([]);
    expect(await titles(u.finHead)).toEqual([]);
    expect((await titles(u.techHead)).length).toBe(3);
    expect((await titles(u.admin)).length).toBe(4);
  });

  it("team members add tasks only for themselves, in their department and projects", async () => {
    const dev = as(db, u.dev);
    const own = await dev.rows<{ added_by_self: boolean; id: string }>(
      `insert into tasks (department_id, project_id, title, assignee_id) values ($1, $2, 'Write tests', $3)
       returning id, added_by_self`, [d.tech, p.p1, u.dev]);
    expect(own[0].added_by_self).toBe(true);
    await denied(() => dev.rows(`insert into tasks (department_id, project_id, title, assignee_id) values ($1, $2, 'For dev2', $3)`, [d.tech, p.p1, u.dev2]));
    await denied(() => dev.rows(`insert into tasks (department_id, project_id, title, assignee_id) values ($1, $2, 'Not my project', $3)`, [d.tech, p.p2, u.dev]));
    await denied(() => dev.rows(`insert into tasks (department_id, title, assignee_id) values ($1, 'Other dept', $2)`, [d.mkt, u.dev]));
    const m = await as(db, u.mktMember).rows(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Post reels', $2) returning id`, [d.mkt, u.mktMember]);
    expect(m).toHaveLength(1);
    // The head sees "Added by me" tasks.
    const seen = await as(db, u.techHead).rows(`select id from tasks where added_by_self`);
    expect(seen).toHaveLength(1);
  });

  it("assignees update progress and status but not details or assignment", async () => {
    const dev = as(db, u.dev);
    expect(await dev.affected(`update tasks set progress = 40, status = 'in_progress' where id = $1`, [devTask])).toBe(1);
    await denied(() => dev.affected(`update tasks set title = 'Renamed' where id = $1`, [devTask]));
    await denied(() => dev.affected(`update tasks set assignee_id = $2 where id = $1`, [devTask, u.dev2]));
    await denied(() => dev.affected(`update tasks set due_date = '2027-01-01' where id = $1`, [devTask]));
    expect(await dev.affected(`update tasks set progress = 99 where id = $1`, [dev2Task])).toBe(0);
    expect(await dev.affected(`update tasks set title = 'Write more tests' where added_by_self and created_by = $1`, [u.dev])).toBe(1);
  });

  it("marking blocked notifies the head; done sets progress to 100", async () => {
    await as(db, u.dev).affected(`update tasks set status = 'blocked' where id = $1`, [devTask]);
    const n = await as(db, u.techHead).rows<{ kind: string }>(`select kind from notifications where kind = 'task_blocked'`);
    expect(n).toHaveLength(1);
    const r = await as(db, u.dev).rows<{ progress: number; completed_at: string | null }>(
      `update tasks set status = 'done' where id = $1 returning progress, completed_at`, [devTask]);
    expect(r[0].progress).toBe(100);
    expect(r[0].completed_at).not.toBeNull();
  });

  it("members delete only their own self-added tasks", async () => {
    expect(await as(db, u.dev).affected(`delete from tasks where id = $1`, [devTask])).toBe(0);
    expect(await as(db, u.dev).affected(`delete from tasks where added_by_self and created_by = $1`, [u.dev])).toBe(1);
  });

  it("notes follow task visibility", async () => {
    expect(await as(db, u.dev).affected(`insert into task_notes (task_id, body) values ($1, 'Waiting on API keys')`, [devTask])).toBe(1);
    await denied(() => as(db, u.mktMember).rows(`insert into task_notes (task_id, body) values ($1, 'x')`, [devTask]));
    await denied(() => as(db, u.dev).rows(`insert into task_notes (task_id, body, author_id) values ($1, 'x', $2)`, [devTask, u.techHead]));
    expect(await as(db, u.mktHead).rows(`select * from task_notes`)).toHaveLength(0);
    expect(await as(db, u.techHead).rows(`select * from task_notes`)).toHaveLength(1);
  });

  it("department flags stay consistent with data", async () => {
    await denied(() => as(db, u.admin).affected(`update departments set uses_projects = false where id = $1`, [d.tech]));
    await denied(() => as(db, u.admin).affected(`update departments set uses_projects = true where id = $1`, [d.mkt]));
  });
});

describe("notifications", () => {
  it("are private, read-only except for marking read", async () => {
    expect(await as(db, u.dev2).rows(`select * from notifications where user_id = $1`, [u.dev])).toHaveLength(0);
    await denied(() => as(db, u.dev).rows(`insert into notifications (user_id, kind, title) values ($1, 'x', 'x')`, [u.dev2]));
    await denied(() => as(db, u.dev).affected(`update notifications set title = 'x' where user_id = $1`, [u.dev]));
    expect(await as(db, u.dev).affected(`update notifications set read_at = now() where user_id = $1`, [u.dev])).toBeGreaterThan(0);
  });

  it("overdue reminders are sent once per task per day", async () => {
    await asOwner(db, `update tasks set due_date = current_date - 3 where id = $1`, [mktTask]);
    await asOwner(db, `select public.notify_overdue_tasks()`);
    await asOwner(db, `select public.notify_overdue_tasks()`);
    const n = await as(db, u.mktMember).rows(`select * from notifications where kind = 'task_overdue'`);
    expect(n).toHaveLength(1);
  });
});

describe("RPCs", () => {
  it("anonymous visitors cannot call any RPC", async () => {
    await denied(() => as(db, null).rows(`select * from public.project_progress()`));
    await denied(() => as(db, null).rows(`select public.set_department_head($1, null)`, [d.mkt]));
    await denied(() => as(db, null).rows(`select public.complete_setup()`));
  });

  it("only the Super Admin completes setup", async () => {
    await denied(() => as(db, u.techHead).rows(`select public.complete_setup()`));
    await as(db, u.admin).rows(`select public.complete_setup()`);
    const s = await asOwner<{ setup_completed_at: string | null }>(db, `select setup_completed_at from app_settings`);
    expect(s[0].setup_completed_at).not.toBeNull();
  });

  it("only the Super Admin changes company settings", async () => {
    expect(await as(db, u.mktHead).affected(`update app_settings set company_domain = 'evil.com'`)).toBe(0);
    const s = await asOwner<{ company_domain: string }>(db, `select company_domain from app_settings`);
    expect(s[0].company_domain).toBe("snazzl.in");
  });

  it("inviting a new head adds a second head; the existing head keeps their powers", async () => {
    const before = await as(db, u.mktHead).rows(`select id from tasks`);
    const newHead = await createUser(db, { email: "newmh@snazzl.in", department: d.mkt, head: true });
    const heads = (await asOwner<{ user_id: string }>(db,
      `select user_id from department_members where department_id = $1 and is_head`, [d.mkt])).map((r) => r.user_id).sort();
    expect(heads).toEqual([u.mktHead, newHead].sort());
    expect(await as(db, u.mktHead).rows(`select id from tasks`)).toHaveLength(before.length);
    expect(await as(db, newHead).rows(`select id from tasks`)).toHaveLength(before.length);
  });
});
