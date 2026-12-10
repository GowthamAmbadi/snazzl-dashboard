// Activity log: every change is recorded with who and when; secrets never enter it; only the
// Super Admin reads it; nobody edits or deletes it.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"tech" | "br", string>;
const u = {} as Record<"admin" | "techHead" | "dev" | "brHead", string>;

type Log = { action: string; table_name: string; actor_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
const logFor = (table: string, rowId: string) =>
  asOwner<Log>(db, `select action, table_name, actor_id, before, after from audit_log where table_name = $1 and row_id = $2 order by id`, [table, rowId]);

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
  d.tech = await createDepartment(db, "Technology");
  d.br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: d.tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  u.brHead = await createUser(db, { email: "bh@snazzl.in", department: d.br, head: true });
});

describe("work is recorded", () => {
  let task: string;
  it("creating a task: who and what", async () => {
    task = (await as(db, u.techHead).rows<{ id: string }>(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Build cart', $2) returning id`, [d.tech, u.dev]))[0].id;
    const [l] = await logFor("tasks", task);
    expect(l).toMatchObject({ action: "insert", actor_id: u.techHead });
    expect(l.after?.title).toBe("Build cart");
  });
  it("updating it: before and after", async () => {
    await as(db, u.dev).affected(`update tasks set status = 'in_progress', progress = 40 where id = $1`, [task]);
    const l = (await logFor("tasks", task)).at(-1)!;
    expect(l).toMatchObject({ action: "update", actor_id: u.dev });
    expect([l.before?.status, l.after?.status]).toEqual(["todo", "in_progress"]);
    expect(l.after?.progress).toBe(40);
  });
  it("notes and deletions too", async () => {
    await as(db, u.dev).affected(`insert into task_notes (task_id, body) values ($1, 'Waiting on design')`, [task]);
    expect(await asOwner(db, `select 1 from audit_log where table_name = 'task_notes' and after ->> 'body' = 'Waiting on design'`)).toHaveLength(1);
    await as(db, u.techHead).affected(`delete from tasks where id = $1`, [task]);
    expect((await logFor("tasks", task)).at(-1)?.action).toBe("delete");
  });
  it("an update that changes nothing real (only the timestamp) is not logged", async () => {
    const t = (await as(db, u.techHead).rows<{ id: string }>(
      `insert into tasks (department_id, title, assignee_id) values ($1, 'Docs', $2) returning id`, [d.tech, u.dev]))[0].id;
    const before = (await logFor("tasks", t)).length;
    await as(db, u.dev).affected(`update tasks set title = title where id = $1`, [t]);
    expect(await logFor("tasks", t)).toHaveLength(before);
  });
});

describe("Business Relations is recorded, secrets are not", () => {
  let brand: string; let cred: string;
  it("brand changes are logged", async () => {
    const list = (await as(db, u.brHead).rows<{ id: string }>(`insert into brand_lists (name) values ('Team A') returning id`))[0].id;
    brand = (await as(db, u.brHead).rows<{ id: string }>(
      `insert into brands (list_id, name, stage) values ($1, 'Kalki Fashion', 'onboarded') returning id`, [list]))[0].id;
    expect((await logFor("brands", brand))[0]).toMatchObject({ action: "insert", actor_id: u.brHead });
  });
  it("setting a partner password is logged as a change, but the password itself is hidden", async () => {
    cred = (await asOwner<{ id: string }>(db, `insert into partner_credentials (brand_id, contact_name) values ($1, 'Meera') returning id`, [brand]))[0].id;
    await as(db, u.brHead).rows(`select set_partner_password($1, 'S3cret!pass')`, [cred]);
    const [l] = await logFor("partner_credential_secrets", cred);
    expect(l.after?.password_enc).toBe("(hidden)");
    const everything = JSON.stringify(await asOwner(db, `select before, after from audit_log`));
    expect(everything).not.toContain("S3cret!pass");
  });
  it("marking a catalogue updated is logged, with who did it", async () => {
    await as(db, u.brHead).rows(`select mark_catalogue_updated($1)`, [cred]);
    const l = (await logFor("partner_credentials", cred)).at(-1)!;
    expect(l).toMatchObject({ action: "update", actor_id: u.brHead });
    expect([l.before?.status, l.after?.status]).toEqual(["details_needed", "ready_to_onboard"]);
  });
  it("catalogue progress on an onboarded brand is logged", async () => {
    await asOwner(db, `insert into onboarded_brands (brand_id) values ($1) on conflict do nothing`, [brand]);
    await as(db, u.brHead).affected(`update onboarded_brands set catalogue_status = 'half_done' where brand_id = $1`, [brand]);
    const [l] = await asOwner<Log>(db, `select action, table_name, actor_id, before, after from audit_log
      where table_name = 'onboarded_brands' and action = 'update' and after ->> 'brand_id' = $1 order by id desc limit 1`, [brand]);
    expect(l).toMatchObject({ actor_id: u.brHead });
    expect(l?.after?.catalogue_status).toBe("half_done");
  });
  it("viewing a password is logged", async () => {
    await as(db, u.brHead).rows(`select reveal_partner_password($1)`, [cred]);
    expect(await asOwner(db, `select 1 from audit_log where table_name = 'credential_access_log' and after ->> 'credential_id' = $1 and after ->> 'action' = 'view'`, [cred])).toHaveLength(1);
  });
});

describe("who can see the log", () => {
  it("only the Super Admin", async () => {
    expect((await as(db, u.admin).rows(`select id from audit_log`)).length).toBeGreaterThan(5);
    expect(await as(db, u.techHead).rows(`select id from audit_log`)).toHaveLength(0);
    expect(await as(db, u.brHead).rows(`select id from audit_log`)).toHaveLength(0);
    expect(await as(db, u.dev).rows(`select id from audit_log`)).toHaveLength(0);
  });
  it("nobody, not even the Super Admin, can add, change or delete entries", async () => {
    await denied(() => as(db, u.admin).affected(`insert into audit_log (action, table_name) values ('insert', 'x')`));
    await denied(() => as(db, u.admin).affected(`update audit_log set action = 'x'`));
    await denied(() => as(db, u.admin).affected(`delete from audit_log`));
  });
});
