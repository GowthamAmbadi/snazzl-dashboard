// Phone notifications: each person manages only their own devices; creating a notification
// never fails because of push (no pg_net in tests, so nothing is sent).
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const u = {} as Record<"admin" | "head" | "dev", string>;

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

const add = (who: string, endpoint: string, owner?: string) =>
  as(db, who).affected(`insert into push_subscriptions (endpoint, p256dh, auth${owner ? ", user_id" : ""}) values ($1, 'key', 'secret'${owner ? ", $2" : ""})`,
    owner ? [endpoint, owner] : [endpoint]);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  const tech = await createDepartment(db, "Technology");
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.head = await createUser(db, { email: "th@snazzl.in", department: tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: tech });
});

describe("devices", () => {
  it("a person registers their own phone and laptop", async () => {
    expect(await add(u.dev, "https://fcm.googleapis.com/fcm/send/dev-phone")).toBe(1);
    expect(await add(u.dev, "https://web.push.apple.com/dev-laptop")).toBe(1);
    expect(await as(db, u.dev).rows(`select id from push_subscriptions`)).toHaveLength(2);
  });
  it("nobody registers a device for someone else, or a non-https address", async () => {
    await denied(() => add(u.head, "https://fcm.googleapis.com/fcm/send/sneaky", u.dev));
    await denied(() => add(u.dev, "http://example.com/push"));
  });
  it("nobody sees or removes another person's devices, not even the Super Admin", async () => {
    expect(await as(db, u.head).rows(`select id from push_subscriptions`)).toHaveLength(0);
    expect(await as(db, u.admin).rows(`select id from push_subscriptions`)).toHaveLength(0);
    expect(await as(db, u.admin).affected(`delete from push_subscriptions`)).toBe(0);
    expect(await as(db, u.dev).affected(`delete from push_subscriptions where endpoint like '%laptop'`)).toBe(1);
  });
  it("signed-out visitors get nothing", async () => {
    await denied(() => as(db, null).rows(`select * from push_subscriptions`));
  });
});

describe("notifications still work with push in place", () => {
  it("assigning a task creates the notification (push is best effort)", async () => {
    await as(db, u.head).affected(`insert into tasks (department_id, title, assignee_id) select id, 'Ship it', $1 from departments limit 1`, [u.dev]);
    expect(await as(db, u.dev).rows(`select id from notifications where kind = 'task_assigned'`)).toHaveLength(1);
  });
});
