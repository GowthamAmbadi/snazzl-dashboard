// Company-wide costs (no department): only Super Admins record, see and budget them; a Super
// Admin's own company-wide claim is approved by another Super Admin; alerts go to Super Admins.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const u = {} as Record<"admin" | "admin2" | "techHead" | "dev" | "finClerk", string>;
let rent: string;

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

const addCompanyWide = (who: string, amount: number, status = "submitted", payee = "Sharma Estates") =>
  as(db, who).rows<{ id: string }>(
    `insert into expenses (amount, expense_date, category_id, department_id, payee, status)
     values ($1, public.today_ist(), $2, null, $3, $4) returning id`, [amount, rent, payee, status]);
const visible = (who: string) =>
  as(db, who).rows<{ payee: string }>(`select payee from expenses where department_id is null order by payee`);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  const tech = await createDepartment(db, "Technology", { usesProjects: true });
  const fin = await createDepartment(db, "Finance");
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.admin2 = await createUser(db, { email: "admin2@snazzl.in", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: tech });
  u.finClerk = await createUser(db, { email: "fc@snazzl.in", department: fin, finance: true });
  rent = (await asOwner<{ id: string }>(db, `insert into expense_categories (name) values ('Rent') returning id`))[0].id;
});

describe("recording company-wide costs", () => {
  it("the Super Admin records them (as paid, from records)", async () => {
    expect(await addCompanyWide(u.admin, 45000, "paid", "Office rent")).toHaveLength(1);
    expect(await addCompanyWide(u.admin2, 3200, "paid", "Electricity")).toHaveLength(1);
  });
  it("Finance, heads and team members cannot", async () => {
    await denied(() => addCompanyWide(u.finClerk, 100, "paid"));
    await denied(() => addCompanyWide(u.finClerk, 100));
    await denied(() => addCompanyWide(u.techHead, 100));
    await denied(() => addCompanyWide(u.dev, 100));
  });
  it("a company-wide cost cannot carry a department project", async () => {
    const [p] = await asOwner<{ id: string }>(db,
      `insert into projects (department_id, name, created_by) select id, 'App', $1 from departments where name = 'Technology' returning id`, [u.admin]);
    await denied(() => as(db, u.admin).rows(
      `insert into expenses (amount, expense_date, category_id, department_id, project_id, payee)
       values (10, public.today_ist(), $1, null, $2, 'x') returning id`, [rent, p.id]));
  });
});

describe("who sees them", () => {
  it("Super Admins see them", async () => {
    expect((await visible(u.admin)).map((r) => r.payee)).toEqual(["Electricity", "Office rent"]);
    expect(await visible(u.admin2)).toHaveLength(2);
  });
  it("Finance, heads and team members do not", async () => {
    expect(await visible(u.finClerk)).toHaveLength(0);
    expect(await visible(u.techHead)).toHaveLength(0);
    expect(await visible(u.dev)).toHaveLength(0);
  });
});

describe("approving them", () => {
  let claim: string;
  it("a Super Admin's own company-wide claim goes to the other Super Admin", async () => {
    claim = (await addCompanyWide(u.admin, 1800, "submitted", "Internet bill"))[0].id;
    const n = await as(db, u.admin2).rows<{ title: string }>(`select title from notifications where kind = 'expense_submitted'`);
    expect(n.map((x) => x.title)).toContain("Expense to approve: ₹1,800.00");
  });
  it("nobody approves their own; heads and Finance cannot approve it", async () => {
    await denied(() => as(db, u.admin).affected(`update expenses set status = 'approved' where id = $1`, [claim]));
    await denied(() => as(db, u.techHead).affected(`update expenses set status = 'approved' where id = $1`, [claim]));
    await denied(() => as(db, u.finClerk).affected(`update expenses set status = 'approved' where id = $1`, [claim]));
  });
  it("the other Super Admin approves; a Super Admin marks it paid (Finance can't)", async () => {
    expect(await as(db, u.admin2).affected(`update expenses set status = 'approved' where id = $1`, [claim])).toBe(1);
    await denied(() => as(db, u.finClerk).affected(`update expenses set status = 'paid' where id = $1`, [claim]));
    expect(await as(db, u.admin2).affected(`update expenses set status = 'paid' where id = $1`, [claim])).toBe(1);
  });
});

describe("company-wide budget", () => {
  it("only the Super Admin sets it, once per month", async () => {
    await denied(() => as(db, u.finClerk).affected(
      `insert into budgets (department_id, project_id, month, amount) values (null, null, date_trunc('month', public.today_ist())::date, 60000)`));
    expect(await as(db, u.admin).affected(
      `insert into budgets (department_id, project_id, month, amount) values (null, null, date_trunc('month', public.today_ist())::date, 60000)`)).toBe(1);
    await denied(() => as(db, u.admin).affected(
      `insert into budgets (department_id, project_id, month, amount) values (null, null, date_trunc('month', public.today_ist())::date, 1)`));
  });
  it("only Super Admins read it", async () => {
    expect(await as(db, u.admin2).rows(`select id from budgets where department_id is null`)).toHaveLength(1);
    expect(await as(db, u.finClerk).rows(`select id from budgets where department_id is null`)).toHaveLength(0);
    expect(await as(db, u.techHead).rows(`select id from budgets where department_id is null`)).toHaveLength(0);
  });
  it("crossing 80% alerts Super Admins only", async () => {
    // Spent so far: 45,000 + 3,200 + 1,800 = 50,000 of 60,000 (83%). Recording one more payment re-checks.
    await addCompanyWide(u.admin, 1, "paid", "Stamp paper");
    const a = await as(db, u.admin).rows<{ title: string }>(`select title from notifications where kind = 'budget_alert'`);
    expect(a.map((x) => x.title)).toEqual(["Company-wide budget at 80%"]);
    expect(await as(db, u.admin2).rows(`select id from notifications where kind = 'budget_alert'`)).toHaveLength(1);
    expect(await as(db, u.finClerk).rows(`select id from notifications where kind = 'budget_alert'`)).toHaveLength(0);
    expect(await as(db, u.techHead).rows(`select id from notifications where kind = 'budget_alert'`)).toHaveLength(0);
  });
});
