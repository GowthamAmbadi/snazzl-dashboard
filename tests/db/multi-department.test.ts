// One person in several departments: invited that way, heads one of them, and gets the
// usual access in each (tasks, assignee lists, expenses), but nothing in other departments.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"mkt" | "ops" | "tech", string>;
const u = {} as Record<"admin" | "priya" | "opsMember" | "techHead", string>;

async function denied(fn: () => Promise<unknown>) {
  let err: unknown;
  try {
    const r = await fn();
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
  d.mkt = await createDepartment(db, "Marketing");
  d.ops = await createDepartment(db, "Operations");
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.opsMember = await createUser(db, { email: "om@snazzl.in", department: d.ops });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: d.tech, head: true });
  // Priya: invited into Marketing (as head) and Operations (as a member).
  await asOwner(db, `insert into invitations (email, full_name, department_ids, head_department_ids)
                     values ('priya@snazzl.in', 'Priya', $1::uuid[], $2::uuid[])`, [`{${d.mkt},${d.ops}}`, `{${d.mkt}}`]);
  u.priya = (await asOwner<{ id: string }>(db, `insert into auth.users (email, raw_user_meta_data) values ('priya@snazzl.in', '{}') returning id`))[0].id;
});

describe("invited into several departments", () => {
  it("joins every department on the invitation, as head where chosen", async () => {
    const m = await asOwner<{ name: string; is_head: boolean }>(db,
      `select d.name, m.is_head from department_members m join departments d on d.id = m.department_id where m.user_id = $1 order by d.name`, [u.priya]);
    expect(m).toEqual([{ name: "Marketing", is_head: true }, { name: "Operations", is_head: false }]);
  });
  it("an invitation cannot make someone head of a department they are not in", async () => {
    await expect(asOwner(db, `insert into invitations (email, department_ids, head_department_ids) values ('x@snazzl.in', '{}', $1::uuid[])`, [`{${d.ops}}`]))
      .rejects.toThrow();
  });
});

describe("access in each department", () => {
  it("as a member of Operations, she adds her own task there", async () => {
    expect(await as(db, u.priya).affected(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Stock check', $2)`, [d.ops, u.priya])).toBe(1);
  });
  it("as head of Marketing, she assigns work to her team there", async () => {
    const mm = await createUser(db, { email: "mm@snazzl.in", department: d.mkt });
    expect(await as(db, u.priya).affected(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Instagram plan', $2)`, [d.mkt, mm])).toBe(1);
  });
  it("she is not a head in Operations, so she cannot assign work to others there", async () => {
    await denied(() => as(db, u.priya).affected(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Count boxes', $2)`, [d.ops, u.opsMember]));
  });
  it("she can claim expenses in both departments", async () => {
    const cat = (await asOwner<{ id: string }>(db, `select id from expense_categories where name = 'Travel'`))[0].id;
    for (const dept of [d.mkt, d.ops]) {
      expect(await as(db, u.priya).affected(
        `insert into expenses (amount, expense_date, category_id, department_id, payee) values (100, public.today_ist(), $1, $2, 'Auto')`, [cat, dept])).toBe(1);
    }
  });
  it("she gets nothing in a department she is not in", async () => {
    const sales = await createDepartment(db, "Sales");
    await denied(() => as(db, u.priya).affected(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Call leads', $2)`, [sales, u.priya]));
    await denied(() => as(db, u.priya).affected(
      `insert into expenses (amount, expense_date, category_id, department_id, payee)
       select 100, public.today_ist(), id, $1, 'Auto' from expense_categories where name = 'Travel'`, [sales]));
  });
});

describe("the Super Admin manages several memberships", () => {
  it("adds a person to a second department and makes them head there", async () => {
    expect(await as(db, u.admin).affected(`insert into department_members (user_id, department_id) values ($1, $2)`, [u.opsMember, d.mkt])).toBe(1);
    await as(db, u.admin).rows(`select public.set_department_head($1, $2)`, [d.ops, u.opsMember]);
    const m = await asOwner<{ department_id: string; is_head: boolean }>(db,
      `select department_id, is_head from department_members where user_id = $1 order by is_head desc`, [u.opsMember]);
    expect(m).toEqual([{ department_id: d.ops, is_head: true }, { department_id: d.mkt, is_head: false }]);
  });
  it("a head cannot add people to departments", async () => {
    await denied(() => as(db, u.techHead).affected(`insert into department_members (user_id, department_id) values ($1, $2)`, [u.opsMember, d.tech]));
  });
});

describe("a department with two heads", () => {
  const h = {} as Record<"dept" | "a" | "b" | "member" | "admin", string>;
  let travel: string;
  beforeAll(async () => {
    h.dept = await createDepartment(db, "Design");
    h.a = await createUser(db, { email: "design-a@snazzl.in", department: h.dept, head: true });
    h.b = await createUser(db, { email: "design-b@snazzl.in", department: h.dept, head: true });
    h.member = await createUser(db, { email: "designer@snazzl.in", department: h.dept });
    h.admin = u.admin;
    travel = (await asOwner<{ id: string }>(db, `select id from expense_categories where name = 'Travel'`))[0].id;
  });
  const notes = (who: string, kind: string) =>
    as(db, who).rows<{ title: string }>(`select title from notifications where kind = $1`, [kind]);

  it("both are heads, and both assign work in the department", async () => {
    const heads = await asOwner(db, `select user_id from department_members where department_id = $1 and is_head`, [h.dept]);
    expect(heads).toHaveLength(2);
    for (const head of [h.a, h.b]) {
      expect(await as(db, head).affected(`insert into tasks (department_id, title, assignee_id) values ($1, 'Poster', $2)`, [h.dept, h.member])).toBe(1);
    }
  });
  it("a blocked task tells both heads", async () => {
    const [t] = await as(db, h.a).rows<{ id: string }>(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Banner', $2) returning id`, [h.dept, h.member]);
    await as(db, h.member).affected(`update tasks set status = 'blocked' where id = $1`, [t.id]);
    expect(await notes(h.a, "task_blocked")).toHaveLength(1);
    expect(await notes(h.b, "task_blocked")).toHaveLength(1);
  });
  it("a member's claim goes to both heads, and either can approve it", async () => {
    const [c] = await as(db, h.member).rows<{ id: string }>(
      `insert into expenses (amount, expense_date, category_id, department_id, payee) values (500, public.today_ist(), $1, $2, 'Print shop') returning id`, [travel, h.dept]);
    expect(await notes(h.a, "expense_submitted")).toHaveLength(1);
    expect(await notes(h.b, "expense_submitted")).toHaveLength(1);
    expect(await as(db, h.b).affected(`update expenses set status = 'approved' where id = $1`, [c.id])).toBe(1);
  });
  it("a head's own claim goes to the Super Admin; the other head cannot approve it", async () => {
    const before = (await notes(h.admin, "expense_submitted")).length;
    const [c] = await as(db, h.a).rows<{ id: string }>(
      `insert into expenses (amount, expense_date, category_id, department_id, payee) values (700, public.today_ist(), $1, $2, 'Cab') returning id`, [travel, h.dept]);
    expect(await notes(h.b, "expense_submitted")).toHaveLength(1); // only the earlier member claim
    expect((await notes(h.admin, "expense_submitted")).length).toBe(before + 1);
    await denied(() => as(db, h.b).affected(`update expenses set status = 'approved' where id = $1`, [c.id]));
    expect(await as(db, h.admin).affected(`update expenses set status = 'approved' where id = $1`, [c.id])).toBe(1);
  });
  it("budget alerts go to the Super Admin, not to the heads", async () => {
    await as(db, h.admin).affected(`insert into budgets (department_id, month, amount) values ($1, date_trunc('month', public.today_ist())::date, 1000)`, [h.dept]);
    // 500 + 700 approved = 120% of 1,000: re-checked on the next approval.
    const [c] = await as(db, h.member).rows<{ id: string }>(
      `insert into expenses (amount, expense_date, category_id, department_id, payee) values (10, public.today_ist(), $1, $2, 'Pins') returning id`, [travel, h.dept]);
    await as(db, h.a).affected(`update expenses set status = 'approved' where id = $1`, [c.id]);
    for (const head of [h.a, h.b]) expect(await notes(head, "budget_alert")).toHaveLength(0);
    expect((await notes(h.admin, "budget_alert")).map((n) => n.title).filter((t) => t.startsWith("Design")).sort())
      .toEqual(["Design budget at 80%", "Design budget reached"]);
  });
  it("removing one head keeps the other", async () => {
    await as(db, h.admin).rows(`select public.remove_department_head($1, $2)`, [h.dept, h.a]);
    const heads = await asOwner<{ user_id: string }>(db, `select user_id from department_members where department_id = $1 and is_head`, [h.dept]);
    expect(heads).toEqual([{ user_id: h.b }]);
    await denied(() => as(db, h.a).affected(`insert into tasks (department_id, title, assignee_id) values ($1, 'Flyer', $2)`, [h.dept, h.member]));
  });
});
