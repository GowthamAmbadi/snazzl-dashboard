// Attendance, leave and work from home: members apply for themselves; only Super Admins decide,
// see everyone's requests, mark attendance and manage holidays.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const u = {} as Record<"admin" | "admin2" | "head" | "dev" | "ops", string>;
let today = "";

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

const day = (offset: number) => asOwner<{ d: string }>(db, `select (public.today_ist() + $1::int)::text as d`, [offset]).then((r) => r[0].d);

async function apply(who: string, f: { kind?: string; type?: string | null; from: string; to?: string; part?: string; reason?: string; forUser?: string }) {
  const rows = await as(db, who).rows<{ id: string; status: string }>(
    `insert into leave_requests (user_id, kind, leave_type, start_date, end_date, day_part, reason)
     values (coalesce($1::uuid, auth.uid()), $2::request_kind, $3::leave_type, $4::date, $5::date, $6::day_part, $7) returning id, status`,
    [f.forUser ?? null, f.kind ?? "leave", f.kind === "wfh" ? null : (f.type ?? "personal"), f.from, f.to ?? f.from, f.part ?? "full", f.reason ?? ""]);
  return rows[0];
}

const setStatus = (who: string, id: string, status: string, note = "") =>
  as(db, who).affected(`update leave_requests set status = $2::request_status, decision_note = $3 where id = $1`, [id, status, note]);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  const tech = await createDepartment(db, "Technology");
  const ops = await createDepartment(db, "Operations");
  u.admin = await createUser(db, { email: "admin@snazzl.in", name: "Admin", superAdmin: true });
  u.admin2 = await createUser(db, { email: "admin2@snazzl.in", name: "Second Admin", superAdmin: true });
  u.head = await createUser(db, { email: "th@snazzl.in", department: tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", name: "Dev", department: tech });
  u.ops = await createUser(db, { email: "ops@snazzl.in", department: ops });
  today = await day(0);
});

describe("applying", () => {
  it("a member applies for leave and every Super Admin is notified", async () => {
    const r = await apply(u.dev, { type: "health", from: await day(3), to: await day(4) });
    expect(r.status).toBe("pending");
    for (const a of [u.admin, u.admin2]) {
      const n = await as(db, a).rows<{ title: string; link: string }>(`select title, link from notifications where kind = 'leave_requested'`);
      expect(n).toHaveLength(1);
      expect(n[0].title).toBe("Dev asked for leave (Health)");
      expect(n[0].link).toBe("/attendance/requests");
    }
  });
  it("a request someone tries to file as already approved still starts as pending", async () => {
    const rows = await as(db, u.ops).rows<{ status: string }>(
      `insert into leave_requests (kind, start_date, end_date, status) values ('wfh', $1, $1, 'approved') returning status`, [await day(5)]);
    expect(rows[0].status).toBe("pending");
  });
  it("Other needs a description; WFH has no leave type", async () => {
    await denied(async () => apply(u.dev, { type: "other", from: await day(20) }));
    expect((await apply(u.dev, { type: "other", from: await day(20), reason: "Passport appointment" })).status).toBe("pending");
    await denied(() => as(db, u.dev).affected(`insert into leave_requests (kind, leave_type, start_date, end_date) values ('wfh', 'health', $1, $1)`, [today]));
  });
  it("dates must make sense", async () => {
    await denied(async () => apply(u.dev, { from: await day(10), to: await day(9) }));
    await denied(async () => apply(u.dev, { from: await day(30), to: await day(31), part: "first_half" }));
    await denied(async () => apply(u.dev, { from: await day(-90) }));
  });
  it("no two requests for the same day, but two halves of one day are fine", async () => {
    await denied(async () => apply(u.dev, { kind: "wfh", from: await day(4) }));
    expect((await apply(u.dev, { from: await day(40), part: "first_half" })).status).toBe("pending");
    expect((await apply(u.dev, { kind: "wfh", from: await day(40), part: "second_half" })).status).toBe("pending");
    await denied(async () => apply(u.dev, { kind: "wfh", from: await day(40), part: "first_half" }));
  });
  it("nobody applies for someone else, except a Super Admin recording it (approved at once)", async () => {
    await denied(async () => apply(u.head, { from: await day(50), forUser: u.dev }));
    const r = await apply(u.admin, { type: "bereavement", from: await day(50), to: await day(52), forUser: u.ops });
    expect(r.status).toBe("approved");
    const n = await as(db, u.ops).rows<{ title: string }>(`select title from notifications where kind = 'leave_decided'`);
    expect(n.map((x) => x.title)).toContain("A Super Admin recorded leave for you");
  });
});

describe("who sees requests", () => {
  it("people see only their own; heads see no one else's; Super Admins see all", async () => {
    const mine = await as(db, u.dev).rows<{ user_id: string }>(`select user_id from leave_requests`);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => r.user_id === u.dev)).toBe(true);
    expect(await as(db, u.head).rows(`select id from leave_requests`)).toHaveLength(0);
    const all = await as(db, u.admin).rows<{ user_id: string }>(`select distinct user_id from leave_requests`);
    expect(all.length).toBeGreaterThanOrEqual(2);
  });
  it("signed-out visitors get nothing", async () => {
    await denied(() => as(db, null).rows(`select * from leave_requests`));
  });
});

describe("deciding", () => {
  it("only a Super Admin approves, never their own request", async () => {
    const r = await apply(u.dev, { from: await day(60) });
    await denied(() => setStatus(u.head, r.id, "approved"));
    await denied(() => setStatus(u.dev, r.id, "approved"));
    expect(await setStatus(u.admin, r.id, "approved")).toBe(1);
    const n = await as(db, u.dev).rows<{ title: string }>(`select title from notifications where kind = 'leave_decided' order by created_at desc limit 1`);
    expect(n[0].title).toBe("Your leave request was approved");

    const own = await apply(u.admin, { kind: "wfh", from: await day(61) });
    await denied(() => setStatus(u.admin, own.id, "approved"));
    expect(await setStatus(u.admin2, own.id, "approved")).toBe(1);
  });
  it("rejecting needs a reason", async () => {
    const r = await apply(u.ops, { from: await day(70) });
    await denied(() => setStatus(u.admin, r.id, "rejected"));
    expect(await setStatus(u.admin, r.id, "rejected", "Launch week")).toBe(1);
  });
  it("a request's details can't be edited after applying", async () => {
    const r = await apply(u.ops, { from: await day(80) });
    await denied(() => as(db, u.ops).affected(`update leave_requests set end_date = end_date + 3 where id = $1`, [r.id]));
    await denied(() => as(db, u.admin).affected(`update leave_requests set status = 'approved', start_date = start_date - 1 where id = $1`, [r.id]));
  });
  it("requests are never deleted", async () => {
    await denied(() => as(db, u.admin).affected(`delete from leave_requests`));
  });
});

describe("cancelling", () => {
  it("the person cancels a pending request, or an approved one before it starts", async () => {
    const a = await apply(u.ops, { from: await day(90) });
    expect(await setStatus(u.ops, a.id, "cancelled")).toBe(1);
    const b = await apply(u.ops, { from: await day(91) });
    await setStatus(u.admin, b.id, "approved");
    expect(await setStatus(u.ops, b.id, "cancelled")).toBe(1);
    // A cancelled request frees the day again.
    expect((await apply(u.ops, { kind: "wfh", from: await day(91) })).status).toBe("pending");
  });
  it("leave that has started can only be cancelled by a Super Admin", async () => {
    const r = await apply(u.head, { from: await day(-2), to: await day(1) });
    await setStatus(u.admin, r.id, "approved");
    await denied(() => setStatus(u.head, r.id, "cancelled"));
    expect(await setStatus(u.admin, r.id, "cancelled")).toBe(1);
    const n = await as(db, u.head).rows<{ title: string }>(`select title from notifications where kind = 'leave_decided' order by created_at desc limit 1`);
    expect(n[0].title).toBe("Your leave was cancelled by a Super Admin");
  });
  it("a rejected request can't be revived", async () => {
    const r = await apply(u.dev, { from: await day(100) });
    await setStatus(u.admin, r.id, "rejected", "No");
    await denied(() => setStatus(u.admin, r.id, "approved"));
  });
});

describe("attendance", () => {
  it("only Super Admins mark attendance", async () => {
    expect(await as(db, u.admin).affected(`insert into attendance (user_id, day, status) values ($1, $2, 'present'), ($3, $2, 'wfh')`, [u.dev, today, u.ops])).toBe(2);
    await denied(async () => as(db, u.head).affected(`insert into attendance (user_id, day, status) values ($1, $2, 'present')`, [u.head, await day(-1)]));
    await denied(() => as(db, u.dev).affected(`update attendance set status = 'present' where user_id = $1`, [u.ops]));
    const r = await as(db, u.admin).rows<{ marked_by: string }>(`select marked_by from attendance where user_id = $1`, [u.dev]);
    expect(r[0].marked_by).toBe(u.admin);
  });
  it("a Super Admin corrects a mark (upsert)", async () => {
    expect(await as(db, u.admin2).affected(
      `insert into attendance (user_id, day, status) values ($1, $2, 'half_day') on conflict (user_id, day) do update set status = excluded.status`, [u.dev, today])).toBe(1);
    const r = await as(db, u.admin).rows<{ status: string; marked_by: string }>(`select status, marked_by from attendance where user_id = $1`, [u.dev]);
    expect(r[0]).toEqual({ status: "half_day", marked_by: u.admin2 });
  });
  it("not for future days", async () => {
    await denied(async () => as(db, u.admin).affected(`insert into attendance (user_id, day, status) values ($1, $2, 'present')`, [u.dev, await day(1)]));
  });
  it("people see only their own attendance; heads see no one else's", async () => {
    expect(await as(db, u.dev).rows(`select * from attendance`)).toHaveLength(1);
    expect(await as(db, u.head).rows(`select * from attendance`)).toHaveLength(0);
    expect(await as(db, u.admin).rows(`select * from attendance`)).toHaveLength(2);
  });
});

describe("holidays and weekly off", () => {
  it("everyone reads holidays; only Super Admins change them", async () => {
    expect(await as(db, u.admin).affected(`insert into holidays (day, name) values ($1, 'Founders day')`, [await day(7)])).toBe(1);
    expect(await as(db, u.dev).rows(`select * from holidays`)).toHaveLength(1);
    await denied(() => as(db, u.head).affected(`insert into holidays (day, name) values ($1, 'My day')`, [today]));
    await denied(() => as(db, u.dev).affected(`delete from holidays`));
  });
  it("only Super Admins change the weekly off; it defaults to Sunday", async () => {
    expect((await as(db, u.dev).rows<{ week_off: number[] }>(`select week_off from app_settings`))[0].week_off).toEqual([0]);
    await denied(() => as(db, u.head).affected(`update app_settings set week_off = '{0,6}'`));
    expect(await as(db, u.admin).affected(`update app_settings set week_off = '{0,6}'`)).toBe(1);
    await denied(() => as(db, u.admin).affected(`update app_settings set week_off = '{7}'`));
  });
});
