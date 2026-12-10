// Phase 3 permission matrix: categories, budgets, expenses (approval flow, salaries, locks),
// settlement periods, budget alerts, performance reviews.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"tech" | "mkt" | "fin", string>;
const u = {} as Record<"admin" | "admin2" | "techHead" | "dev" | "dev2" | "mktHead" | "mktMember" | "finHead" | "finClerk", string>;
const cat = {} as Record<"travel" | "salary" | "software", string>;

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

type Row = { id: string };
const submit = (who: string, dept: string, amount: number, category = cat.travel, date = "public.today_ist()") =>
  as(db, who).rows<Row>(
    `insert into expenses (amount, expense_date, category_id, department_id, payee)
     values ($1, ${date}, $2, $3, 'Uber') returning id`, [amount, category, dept]);
const status = async (id: string) =>
  (await asOwner<{ status: string }>(db, `select status from expenses where id = $1`, [id]))[0].status;

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  d.mkt = await createDepartment(db, "Marketing");
  d.fin = await createDepartment(db, "Finance");
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.admin2 = await createUser(db, { email: "admin2@snazzl.in", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: d.tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  u.dev2 = await createUser(db, { email: "dev2@snazzl.in", department: d.tech });
  u.mktHead = await createUser(db, { email: "mh@snazzl.in", department: d.mkt, head: true });
  u.mktMember = await createUser(db, { email: "mm@snazzl.in", department: d.mkt });
  u.finHead = await createUser(db, { email: "fh@snazzl.in", department: d.fin, head: true, finance: true });
  u.finClerk = await createUser(db, { email: "fc@snazzl.in", department: d.fin, finance: true });
  const c = await asOwner<{ id: string; name: string }>(db, `select id, name from expense_categories`);
  cat.travel = c.find((x) => x.name === "Travel")!.id;
  cat.salary = c.find((x) => x.name === "Salaries")!.id;
  cat.software = c.find((x) => x.name === "Software and subscriptions")!.id;
});

describe("categories", () => {
  it("everyone sees the categories they can use; salaries only for the Super Admin", async () => {
    expect(await as(db, u.dev).rows(`select id from expense_categories`)).toHaveLength(7);
    expect(await as(db, u.techHead).rows(`select id from expense_categories`)).toHaveLength(7);
    expect(await as(db, u.finClerk).rows(`select id from expense_categories`)).toHaveLength(7);
    expect(await as(db, u.admin).rows(`select id from expense_categories`)).toHaveLength(8);
  });
  it("only the Super Admin edits categories; nobody deletes them", async () => {
    await denied(() => as(db, u.techHead).rows(`insert into expense_categories (name) values ('Snacks')`));
    await denied(() => as(db, u.finClerk).rows(`insert into expense_categories (name) values ('Snacks')`));
    expect(await as(db, u.admin).affected(`insert into expense_categories (name) values ('Legal')`)).toBe(1);
    await denied(() => as(db, u.admin).affected(`delete from expense_categories where name = 'Legal'`));
    expect(await as(db, u.admin).affected(`update expense_categories set active = false where name = 'Legal'`)).toBe(1);
  });
});

describe("budgets", () => {
  it("only the Super Admin sets budgets", async () => {
    expect(await as(db, u.admin).affected(
      `insert into budgets (department_id, month, amount) values ($1, date_trunc('month', public.today_ist())::date, 100000), ($2, date_trunc('month', public.today_ist())::date, 1000)`,
      [d.tech, d.mkt])).toBe(2);
    await denied(() => as(db, u.techHead).rows(`insert into budgets (department_id, month, amount) values ($1, '2027-01-01', 5)`, [d.tech]));
    await denied(() => as(db, u.finClerk).rows(`insert into budgets (department_id, month, amount) values ($1, '2027-01-01', 5)`, [d.tech]));
    await denied(() => as(db, u.admin).rows(`insert into budgets (department_id, month, amount) values ($1, '2027-01-15', 5)`, [d.tech]));
  });
  it("only the Super Admin sees budgets: not heads, not Finance, not members", async () => {
    expect(await as(db, u.admin).rows(`select id from budgets`)).toHaveLength(2);
    expect(await as(db, u.techHead).rows(`select id from budgets`)).toHaveLength(0);
    expect(await as(db, u.mktHead).rows(`select id from budgets`)).toHaveLength(0);
    expect(await as(db, u.finClerk).rows(`select id from budgets`)).toHaveLength(0);
    expect(await as(db, u.finHead).rows(`select id from budgets`)).toHaveLength(0);
    expect(await as(db, u.dev).rows(`select id from budgets`)).toHaveLength(0);
  });
});

describe("submitting expenses", () => {
  it("members submit claims for their own department only", async () => {
    const [e] = await submit(u.dev, d.tech, 1200);
    expect(await status(e.id)).toBe("submitted");
    await denied(() => submit(u.dev, d.mkt, 100));
  });
  it("claims are always in the submitter's name and start as Submitted", async () => {
    const r = await as(db, u.dev).rows<{ submitted_by: string }>(
      `insert into expenses (amount, expense_date, category_id, department_id, payee, submitted_by)
       values (50, public.today_ist(), $1, $2, 'Cafe', $3) returning submitted_by`, [cat.travel, d.tech, u.dev2]);
    expect(r[0].submitted_by).toBe(u.dev);
    await denied(() => as(db, u.dev).rows(`insert into expenses (amount, expense_date, category_id, department_id, payee, status) values (5, public.today_ist(), $1, $2, 'x', 'approved')`, [cat.travel, d.tech]));
    await denied(() => as(db, u.dev).rows(`insert into expenses (amount, expense_date, category_id, department_id, payee, status) values (5, public.today_ist(), $1, $2, 'x', 'paid')`, [cat.travel, d.tech]));
  });
  it("only the Super Admin records salaries", async () => {
    await denied(() => submit(u.dev, d.tech, 50000, cat.salary));
    await denied(() => submit(u.techHead, d.tech, 50000, cat.salary));
    await denied(() => as(db, u.finClerk).rows(`insert into expenses (amount, expense_date, category_id, department_id, payee, status)
       values (1, public.today_ist(), $1, $2, 'x', 'paid')`, [cat.salary, d.tech]));
    const r = await as(db, u.admin).rows<{ historical: boolean }>(
      `insert into expenses (amount, expense_date, category_id, department_id, payee, status)
       values (90000, public.today_ist(), $1, $2, 'Dev salary', 'paid') returning historical`, [cat.salary, d.tech]);
    expect(r[0].historical).toBe(true);
  });
  it("past payments (fast entry) only by the Super Admin", async () => {
    const r = await as(db, u.admin).rows<{ historical: boolean; paid_by: string }>(
      `insert into expenses (amount, expense_date, category_id, department_id, payee, status)
       values (3000, public.today_ist() - 3, $1, $2, 'Figma', 'paid') returning historical, paid_by`, [cat.software, d.tech]);
    expect(r[0]).toEqual({ historical: true, paid_by: u.admin });
  });
});

describe("who sees which expenses", () => {
  it("members see only their own claims", async () => {
    expect((await as(db, u.dev).rows(`select id from expenses`)).length).toBe(2);
    expect(await as(db, u.dev2).rows(`select id from expenses`)).toHaveLength(0);
    expect(await as(db, u.mktMember).rows(`select id from expenses`)).toHaveLength(0);
  });
  it("heads see their department's claims (to approve them) but never salaries; Finance sees only its own", async () => {
    const head = await as(db, u.techHead).rows<{ category_id: string }>(`select category_id from expenses`);
    expect(head.length).toBe(3);
    expect(head.some((r) => r.category_id === cat.salary)).toBe(false);
    expect(await as(db, u.mktHead).rows(`select id from expenses`)).toHaveLength(0);
    expect(await as(db, u.finClerk).rows(`select id from expenses`)).toHaveLength(0);
    expect((await as(db, u.admin).rows(`select id from expenses`)).length).toBe(4);
    expect((await as(db, u.admin).rows(`select id from expenses where category_id = $1`, [cat.salary])).length).toBe(1);
  });
  it("salary rows can't be changed by heads even by guessing the id", async () => {
    const [{ id }] = await asOwner<Row>(db, `select id from expenses where category_id = $1`, [cat.salary]);
    expect(await as(db, u.techHead).affected(`update expenses set note = 'x' where id = $1`, [id])).toBe(0);
  });
});

describe("approval flow", () => {
  it("nobody approves their own expense; other members and other heads can't either", async () => {
    const [e] = await submit(u.dev, d.tech, 700);
    await denied(() => as(db, u.dev).affected(`update expenses set status = 'approved' where id = $1`, [e.id]));
    await denied(() => as(db, u.dev2).affected(`update expenses set status = 'approved' where id = $1`, [e.id]));
    await denied(() => as(db, u.mktHead).affected(`update expenses set status = 'approved' where id = $1`, [e.id]));
    expect(await as(db, u.techHead).affected(`update expenses set status = 'approved' where id = $1`, [e.id])).toBe(1);
    const n = await as(db, u.dev).rows<{ kind: string }>(`select kind from notifications where kind = 'expense_approved'`);
    expect(n).toHaveLength(1);
  });

  it("a head's own expense goes to the Super Admin", async () => {
    const [e] = await submit(u.techHead, d.tech, 900);
    await denied(() => as(db, u.techHead).affected(`update expenses set status = 'approved' where id = $1`, [e.id]));
    const toAdmin = await as(db, u.admin).rows(`select id from notifications where kind = 'expense_submitted'`);
    expect(toAdmin.length).toBeGreaterThan(0);
    expect(await as(db, u.admin).affected(`update expenses set status = 'approved' where id = $1`, [e.id])).toBe(1);
  });

  it("the Super Admin's own expense needs another Super Admin", async () => {
    const [e] = await submit(u.admin, d.mkt, 400);
    await denied(() => as(db, u.admin).affected(`update expenses set status = 'approved' where id = $1`, [e.id]));
    expect(await as(db, u.admin2).affected(`update expenses set status = 'approved' where id = $1`, [e.id])).toBe(1);
  });

  it("rejecting needs a reason; the submitter can fix and resubmit", async () => {
    const [e] = await submit(u.dev, d.tech, 300);
    await denied(() => as(db, u.techHead).affected(`update expenses set status = 'rejected' where id = $1`, [e.id]));
    expect(await as(db, u.techHead).affected(`update expenses set status = 'rejected', rejection_reason = 'No receipt' where id = $1`, [e.id])).toBe(1);
    const n = await as(db, u.dev).rows<{ body: string }>(`select body from notifications where kind = 'expense_rejected'`);
    expect(n[0].body).toBe("No receipt");
    await denied(() => as(db, u.dev2).affected(`update expenses set status = 'submitted' where id = $1`, [e.id]));
    expect(await as(db, u.dev).affected(`update expenses set status = 'submitted', amount = 280 where id = $1`, [e.id])).toBe(1);
    expect(await status(e.id)).toBe("submitted");
  });

  it("only the Super Admin marks paid; only the Super Admin corrects or deletes paid records", async () => {
    const [{ id }] = await asOwner<Row>(db, `select id from expenses where status = 'approved' and amount = 700`);
    await denied(() => as(db, u.techHead).affected(`update expenses set status = 'paid' where id = $1`, [id]));
    await denied(() => as(db, u.finClerk).affected(`update expenses set status = 'paid' where id = $1`, [id]));
    expect(await as(db, u.admin).affected(`update expenses set status = 'paid', payment_ref = 'UTR123' where id = $1`, [id])).toBe(1);
    // Paid: the submitter, the head and Finance can't touch it; the Super Admin can correct it.
    await denied(() => as(db, u.dev).affected(`update expenses set amount = 1 where id = $1`, [id]));
    await denied(() => as(db, u.techHead).affected(`update expenses set amount = 1 where id = $1`, [id]));
    await denied(() => as(db, u.finClerk).affected(`update expenses set amount = 1 where id = $1`, [id]));
    expect(await as(db, u.admin).affected(`update expenses set amount = 710, expense_date = public.today_ist() - 1, payee = 'Uber (fixed)' where id = $1`, [id])).toBe(1);
    await denied(() => as(db, u.admin).affected(`update expenses set status = 'approved' where id = $1`, [id]));
    await denied(() => as(db, u.dev).affected(`delete from expenses where id = $1`, [id]));
    // Recorded payments: the Super Admin can delete a wrong one.
    const [p] = await as(db, u.admin).rows<Row>(`insert into expenses (amount, expense_date, category_id, department_id, payee, status)
       values (5, public.today_ist(), $1, $2, 'Typo', 'paid') returning id`, [cat.travel, d.tech]);
    expect(await as(db, u.admin).affected(`delete from expenses where id = $1`, [p.id])).toBe(1);
  });

  it("submitters edit only before approval; approved amounts are fixed", async () => {
    const [e] = await submit(u.dev, d.tech, 150);
    expect(await as(db, u.dev).affected(`update expenses set amount = 160, note = 'auto' where id = $1`, [e.id])).toBe(1);
    await as(db, u.techHead).affected(`update expenses set status = 'approved' where id = $1`, [e.id]);
    await denied(() => as(db, u.dev).affected(`update expenses set amount = 999 where id = $1`, [e.id]));
    await denied(() => as(db, u.finClerk).affected(`update expenses set amount = 999 where id = $1`, [e.id]));
    await denied(() => as(db, u.dev).affected(`delete from expenses where id = $1`, [e.id]));
    expect(await as(db, u.admin).affected(`update expenses set amount = 155 where id = $1`, [e.id])).toBe(1);
  });

  it("decision fields can't be forged directly", async () => {
    const [e] = await submit(u.dev, d.tech, 75);
    await as(db, u.dev).affected(`update expenses set approver_id = $2, paid_by = $2 where id = $1`, [e.id, u.admin]);
    const r = await asOwner<{ approver_id: string | null; paid_by: string | null }>(db, `select approver_id, paid_by from expenses where id = $1`, [e.id]);
    expect(r[0]).toEqual({ approver_id: null, paid_by: null });
  });
});

describe("budget alerts", () => {
  it("80% and 100% alerts go only to Super Admins, once each", async () => {
    // Marketing budget 1000; admin's approved 400 above. Add 450 -> 85%.
    const [e] = await submit(u.mktMember, d.mkt, 450);
    await as(db, u.mktHead).affected(`update expenses set status = 'approved' where id = $1`, [e.id]);
    const admin = async () => (await as(db, u.admin).rows<{ title: string }>(
      `select title from notifications where kind = 'budget_alert' and title like 'Marketing%' order by created_at`)).map((x) => x.title);
    expect(await admin()).toEqual(["Marketing budget at 80%"]);
    expect((await as(db, u.admin2).rows(`select id from notifications where title = 'Marketing budget at 80%'`)).length).toBe(1);
    const [e2] = await submit(u.mktMember, d.mkt, 200);
    await as(db, u.mktHead).affected(`update expenses set status = 'approved' where id = $1`, [e2.id]);
    expect(await admin()).toEqual(["Marketing budget at 80%", "Marketing budget reached"]);
    for (const who of [u.mktHead, u.techHead, u.finClerk, u.finHead, u.mktMember]) {
      expect(await as(db, who).rows(`select id from notifications where kind = 'budget_alert'`)).toHaveLength(0);
    }
  });
});

describe("closing periods", () => {
  const lastMonth = `(date_trunc('month', public.today_ist()) - interval '10 days')::date`;
  it("only the Super Admin closes, only ended periods, only when nothing is open", async () => {
    const [e] = await submit(u.dev, d.tech, 500, cat.travel, lastMonth);
    await denied(() => as(db, u.techHead).rows(`select close_period('month', ${lastMonth})`));
    await denied(() => as(db, u.finClerk).rows(`select close_period('month', ${lastMonth})`));
    await denied(() => as(db, u.admin).rows(`select close_period('month', public.today_ist())`));
    await denied(() => as(db, u.admin).rows(`select close_period('month', ${lastMonth})`)); // open claim
    await as(db, u.techHead).affected(`update expenses set status = 'rejected', rejection_reason = 'dup' where id = $1`, [e.id]);
    expect(await as(db, u.admin).rows(`select close_period('month', ${lastMonth})`)).toHaveLength(1);
  });
  it("a closed period is locked for everyone, the Super Admin included", async () => {
    await denied(() => submit(u.dev, d.tech, 10, cat.travel, lastMonth));
    await denied(() => as(db, u.admin).rows(`insert into expenses (amount, expense_date, category_id, department_id, payee, status) values (5, ${lastMonth}, $1, $2, 'x', 'paid')`, [cat.travel, d.tech]));
    const [{ id }] = await asOwner<Row>(db, `select id from expenses where expense_date = ${lastMonth}`);
    await denied(() => as(db, u.dev).affected(`update expenses set status = 'submitted' where id = $1`, [id]));
    await denied(() => as(db, u.admin).affected(`delete from expenses where id = $1`, [id]));
    await denied(() => as(db, u.dev).affected(`update expenses set expense_date = public.today_ist() where id = $1`, [id]));
  });
  it("only the Super Admin reopens", async () => {
    const [{ id }] = await asOwner<Row>(db, `select id from settlement_periods`);
    await denied(() => as(db, u.finClerk).rows(`select reopen_period($1)`, [id]));
    await as(db, u.admin).rows(`select reopen_period($1)`, [id]);
    expect(await asOwner(db, `select id from settlement_periods`)).toHaveLength(0);
  });
});

describe("performance reviews", () => {
  it("heads review their own people; the Super Admin reviews anyone; nobody reviews themselves", async () => {
    expect(await as(db, u.techHead).affected(`insert into performance_reviews (user_id, period_month, rating, strengths) values ($1, date_trunc('month', public.today_ist())::date, 4, 'Ships fast')`, [u.dev])).toBe(1);
    await denied(() => as(db, u.mktHead).rows(`insert into performance_reviews (user_id, period_month, rating) values ($1, '2026-11-01', 3)`, [u.dev]));
    await denied(() => as(db, u.techHead).rows(`insert into performance_reviews (user_id, period_month, rating) values ($1, '2026-11-01', 5)`, [u.techHead]));
    expect(await as(db, u.admin).affected(`insert into performance_reviews (user_id, period_month, rating) values ($1, '2026-11-01', 5)`, [u.techHead])).toBe(1);
  });
  it("team members never see reviews, not even their own; neither does Finance", async () => {
    for (const who of [u.dev, u.dev2, u.mktMember, u.finClerk]) {
      expect(await as(db, who).rows(`select id from performance_reviews`)).toHaveLength(0);
    }
    expect(await as(db, u.techHead).rows(`select id from performance_reviews`)).toHaveLength(1);
    expect(await as(db, u.admin).rows(`select id from performance_reviews`)).toHaveLength(2);
  });
});

describe("activity log", () => {
  it("money changes are logged and visible only to the Super Admin", async () => {
    const r = await as(db, u.admin).rows(`select id from audit_log where table_name in ('expenses', 'budgets', 'settlement_periods')`);
    expect(r.length).toBeGreaterThan(5);
    expect(await as(db, u.finClerk).rows(`select id from audit_log`)).toHaveLength(0);
  });
});
