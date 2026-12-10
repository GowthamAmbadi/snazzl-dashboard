// Phase 4 permission matrix: Business Relations lists, brands, stage history, onboarding,
// partner credentials (encrypted passwords), Operations' catalogue queue, BR weekly targets.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, asService, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"br" | "ops" | "tech", string>;
const u = {} as Record<"techHead" | "admin" | "brHead" | "ankith" | "rohan" | "aabh" | "ops" | "dev" | "fin", string>;
const list = {} as Record<"shared" | "solo", string>;
let brandA: string;   // on the shared "Ankith, Rohan" list
let brandB: string;   // on Aabhhieshek's own list
let cred: string;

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
  d.br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  d.ops = await createDepartment(db, "Operations");
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  await asOwner(db, `update departments set catalogue_team = true where id = $1`, [d.ops]);
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.brHead = await createUser(db, { email: "brhead@snazzl.in", department: d.br, head: true });
  u.ankith = await createUser(db, { email: "ankith@snazzl.in", department: d.br });
  u.rohan = await createUser(db, { email: "rohan@snazzl.in", department: d.br });
  u.aabh = await createUser(db, { email: "aabh@snazzl.in", department: d.br });
  u.ops = await createUser(db, { email: "ops@snazzl.in", department: d.ops });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  u.techHead = await createUser(db, { email: "techhead@snazzl.in", department: d.tech, head: true });
  u.fin = await createUser(db, { email: "fin@snazzl.in", department: d.tech, finance: true });
});

describe("brand lists", () => {
  it("only the Super Admin and BR head create lists and choose who is on them", async () => {
    await denied(() => as(db, u.ankith).rows(`insert into brand_lists (name) values ('Mine')`));
    list.shared = (await as(db, u.brHead).rows<{ id: string }>(`insert into brand_lists (name) values ('Ankith, Rohan') returning id`))[0].id;
    list.solo = (await as(db, u.admin).rows<{ id: string }>(`insert into brand_lists (name) values ('Aabhhieshek') returning id`))[0].id;
    await as(db, u.brHead).affected(`insert into brand_list_members (list_id, user_id) values ($1, $2), ($1, $3)`, [list.shared, u.ankith, u.rohan]);
    await as(db, u.brHead).affected(`insert into brand_list_members (list_id, user_id) values ($1, $2)`, [list.solo, u.aabh]);
    await denied(() => as(db, u.ankith).rows(`insert into brand_list_members (list_id, user_id) values ($1, $2)`, [list.solo, u.ankith]));
  });
  it("only Business Relations people can be on a list", async () => {
    await denied(() => as(db, u.brHead).rows(`insert into brand_list_members (list_id, user_id) values ($1, $2)`, [list.shared, u.dev]));
  });
});

describe("brands and sharing", () => {
  it("members add brands to their own lists only; new brands start at Not set", async () => {
    const r = await as(db, u.ankith).rows<{ id: string; stage: string }>(
      `insert into brands (list_id, name, stage, lead_name, phone) values ($1, 'Kalki Fashion', 'onboarded', 'Meera', '98450 00000') returning id, stage`, [list.shared]);
    brandA = r[0].id;
    expect(r[0].stage).toBe("not_set");
    await denied(() => as(db, u.ankith).rows(`insert into brands (list_id, name) values ($1, 'Sneaky')`, [list.solo]));
    brandB = (await as(db, u.aabh).rows<{ id: string }>(`insert into brands (list_id, name) values ($1, 'Biba Kids') returning id`, [list.solo]))[0].id;
  });
  it("one record per brand", async () => {
    await denied(() => as(db, u.rohan).rows(`insert into brands (list_id, name) values ($1, ' kalki fashion ')`, [list.shared]));
  });
  it("partners on a shared list see and update the same record", async () => {
    expect(await as(db, u.rohan).affected(`update brands set lead_status = 'Call back Monday' where id = $1`, [brandA])).toBe(1);
    const seen = await as(db, u.ankith).rows<{ lead_status: string }>(`select lead_status from brands where id = $1`, [brandA]);
    expect(seen[0].lead_status).toBe("Call back Monday");
  });
  it("others see only their own lists; the head and Super Admin see all; other departments none", async () => {
    const names = async (who: string) => (await as(db, who).rows<{ name: string }>(`select name from brands order by name`)).map((r) => r.name);
    expect(await names(u.ankith)).toEqual(["Kalki Fashion"]);
    expect(await names(u.aabh)).toEqual(["Biba Kids"]);
    expect(await names(u.brHead)).toEqual(["Biba Kids", "Kalki Fashion"]);
    expect(await names(u.admin)).toEqual(["Biba Kids", "Kalki Fashion"]);
    for (const who of [u.ops, u.dev, u.fin]) expect(await names(who)).toEqual([]);
    expect(await as(db, u.aabh).affected(`update brands set remarks = 'x' where id = $1`, [brandA])).toBe(0);
  });
  it("members cannot move a brand to another list or delete it", async () => {
    await denied(() => as(db, u.ankith).affected(`update brands set list_id = $2 where id = $1`, [brandA, list.solo]));
    expect(await as(db, u.ankith).affected(`delete from brands where id = $1`, [brandA])).toBe(0);
  });
});

describe("stage changes need a remark and are kept forever", () => {
  it("the stage can't be changed directly, only with a remark", async () => {
    await denied(() => as(db, u.ankith).affected(`update brands set stage = 'follow_up_required' where id = $1`, [brandA]));
    await denied(() => as(db, u.ankith).rows(`select change_brand_stage($1, 'follow_up_required', '   ')`, [brandA]));
    await as(db, u.ankith).rows(`select change_brand_stage($1, 'follow_up_required', 'Asked to call after Diwali')`, [brandA]);
    const h = await as(db, u.rohan).rows<{ old_stage: string; new_stage: string; remark: string; changed_by: string }>(
      `select old_stage, new_stage, remark, changed_by from brand_stage_history where brand_id = $1`, [brandA]);
    expect(h).toEqual([{ old_stage: "not_set", new_stage: "follow_up_required", remark: "Asked to call after Diwali", changed_by: u.ankith }]);
  });
  it("people outside the list can't change its brands", async () => {
    await denied(() => as(db, u.aabh).rows(`select change_brand_stage($1, 'denied_partnership', 'no')`, [brandA]));
    await denied(() => as(db, u.dev).rows(`select change_brand_stage($1, 'denied_partnership', 'no')`, [brandA]));
  });
  it("history can never be edited or deleted, even by the Super Admin", async () => {
    await denied(() => as(db, u.admin).affected(`update brand_stage_history set remark = 'edited' where brand_id = $1`, [brandA]));
    await denied(() => as(db, u.admin).affected(`delete from brand_stage_history where brand_id = $1`, [brandA]));
    await denied(() => as(db, u.brHead).rows(`insert into brand_stage_history (brand_id, new_stage, remark) values ($1, 'onboarded', 'fake')`, [brandA]));
    await denied(() => asOwner(db, `update brand_stage_history set remark = 'edited'`)); // not even the server
    expect(await as(db, u.aabh).rows(`select * from brand_stage_history where brand_id = $1`, [brandA])).toHaveLength(0);
  });
  it("moving to Onboarded creates the onboarded brand and partner credential records", async () => {
    await as(db, u.rohan).rows(`select change_brand_stage($1, 'onboarded', 'Agreement signed, 18% commission')`, [brandA]);
    const o = await as(db, u.ankith).rows<{ contact: string; catalogue_status: string }>(`select contact, catalogue_status from onboarded_brands where brand_id = $1`, [brandA]);
    expect(o).toEqual([{ contact: "Meera", catalogue_status: "pending" }]);
    // Partner records are for Technology now: the BR team doesn't see them, the Tech head does.
    expect(await as(db, u.ankith).rows(`select id from partner_credentials where brand_id = $1`, [brandA])).toHaveLength(0);
    const c = await as(db, u.techHead).rows<{ id: string; status: string; has_password: boolean }>(`select id, status, has_password from partner_credentials where brand_id = $1`, [brandA]);
    expect(c[0].status).toBe("details_needed");
    cred = c[0].id;
    expect(await as(db, u.aabh).rows(`select id from onboarded_brands`)).toHaveLength(0);
  });
  it("onboarded details are editable by the team; commission must be a valid %", async () => {
    expect(await as(db, u.ankith).affected(`update onboarded_brands set category = 'women', commission_pct = 18 where brand_id = $1`, [brandA])).toBe(1);
    await denied(() => as(db, u.ankith).affected(`update onboarded_brands set commission_pct = 140 where brand_id = $1`, [brandA]));
  });
});

describe("partner access (Technology head and Super Admins)", () => {
  it("only the Technology head and Super Admins see partner records", async () => {
    expect(await as(db, u.techHead).rows(`select id from partner_credentials`)).toHaveLength(1);
    expect(await as(db, u.admin).rows(`select id from partner_credentials`)).toHaveLength(1);
    for (const who of [u.brHead, u.ankith, u.rohan, u.ops, u.dev, u.fin]) {
      expect(await as(db, who).rows(`select id from partner_credentials`)).toHaveLength(0);
    }
  });
  it("only the Technology head and Super Admins set passwords; nobody can read the encrypted table", async () => {
    await denied(() => as(db, u.ankith).rows(`select set_partner_password($1, 'x')`, [cred]));
    await denied(() => as(db, u.brHead).rows(`select set_partner_password($1, 'x')`, [cred]));
    await denied(() => as(db, u.dev).rows(`select set_partner_password($1, 'x')`, [cred]));
    await as(db, u.techHead).rows(`select set_partner_password($1, 'S3cret!pass')`, [cred]);
    for (const who of [u.admin, u.techHead, u.brHead, u.ankith, u.ops]) {
      await denied(() => as(db, who).rows(`select * from partner_credential_secrets`));
    }
    const raw = await asOwner<{ enc: string }>(db, `select encode(password_enc, 'escape') as enc from partner_credential_secrets`);
    expect(raw[0].enc).not.toContain("S3cret!pass");
    expect((await as(db, u.techHead).rows<{ has_password: boolean }>(`select has_password from partner_credentials where id = $1`, [cred]))[0].has_password).toBe(true);
  });
  it("revealing works only for the Technology head and Super Admins, and every view is logged", async () => {
    for (const who of [u.ankith, u.brHead, u.ops, u.fin, u.dev]) await denied(() => as(db, who).rows(`select reveal_partner_password($1)`, [cred]));
    const r = await as(db, u.techHead).rows<{ p: string }>(`select reveal_partner_password($1) as p`, [cred]);
    expect(r[0].p).toBe("S3cret!pass");
    await as(db, u.admin).rows(`select reveal_partner_password($1)`, [cred]);
    const log = await as(db, u.techHead).rows<{ action: string; user_id: string }>(`select action, user_id from credential_access_log order by at, id`);
    expect(log.map((x) => x.action)).toEqual(["set", "view", "view"]);
    expect(await as(db, u.brHead).rows(`select * from credential_access_log`)).toHaveLength(0);
  });
  it("the import (server) stores passwords encrypted and logs them as imported", async () => {
    await asService(db, `select set_partner_password($1, 'Imported#1')`, [cred]);
    const log = await asOwner<{ action: string }>(db, `select action from credential_access_log order by id desc limit 1`);
    expect(log[0].action).toBe("import");
  });
  it("BR people can't change partner records; nobody can flip the has-password flag directly", async () => {
    expect(await as(db, u.ankith).affected(`update partner_credentials set status = 'onboarded' where id = $1`, [cred])).toBe(0);
    expect(await as(db, u.brHead).affected(`update partner_credentials set status = 'onboarded' where id = $1`, [cred])).toBe(0);
    await as(db, u.techHead).affected(`update partner_credentials set has_password = false where id = $1`, [cred]);
    expect((await asOwner<{ has_password: boolean }>(db, `select has_password from partner_credentials where id = $1`, [cred]))[0].has_password).toBe(true);
  });
});

describe("Operations' catalogue queue", () => {
  it("Operations sees the queue but no credential rows", async () => {
    expect(await as(db, u.ops).rows(`select * from partner_credentials`)).toHaveLength(0);
    const q = await as(db, u.ops).rows<Record<string, unknown>>(`select * from catalogue_queue()`);
    expect(q).toHaveLength(1);
    expect(Object.keys(q[0])).not.toContain("email");
    expect(q[0].brand_name).toBe("Kalki Fashion");
    expect(await as(db, u.dev).rows(`select * from catalogue_queue()`)).toHaveLength(0);
  });
  it("Operations marks the catalogue updated; then the Technology head marks the partner onboarded", async () => {
    await denied(() => as(db, u.dev).rows(`select mark_catalogue_updated($1)`, [cred]));
    await as(db, u.ops).rows(`select mark_catalogue_updated($1)`, [cred]);
    expect((await asOwner<{ status: string }>(db, `select status from partner_credentials where id = $1`, [cred]))[0].status).toBe("ready_to_onboard");
    await denied(() => as(db, u.ops).rows(`select mark_catalogue_updated($1)`, [cred]));
    expect(await as(db, u.techHead).affected(`update partner_credentials set status = 'onboarded' where id = $1`, [cred])).toBe(1);
  });
});

describe("BR weekly targets", () => {
  it("contacts, follow-ups, onboardings and catalogues count for the person who did them", async () => {
    const metric = async (key: string, source: string) => (await asOwner<{ id: string }>(db,
      `insert into target_metrics (department_id, key, label, source, default_target) values ($1, $2, $2, $3::target_source, 5) returning id`, [d.br, key, source]))[0].id;
    const contacted = await metric("contacted", "br_contacted");
    const followups = await metric("followups", "br_followups");
    const onboarded = await metric("onboarded", "br_onboarded");
    const catalogues = await metric("catalogues", "br_catalogues");
    // Aabhhieshek contacts a brand that needed a follow-up.
    await as(db, u.aabh).rows(`select change_brand_stage($1, 're_approach_required', 'Owner travelling')`, [brandB]);
    await as(db, u.aabh).affected(`update brands set last_contacted = public.today_ist() where id = $1`, [brandB]);
    await as(db, u.ankith).affected(`update onboarded_brands set catalogue_status = 'done' where brand_id = $1`, [brandA]);
    const prog = async (who: string) => Object.fromEntries((await as(db, who).rows<{ user_id: string; metric_id: string; actual: string }>(
      `select * from weekly_target_progress(public.today_ist())`)).filter((r) => r.user_id === who).map((r) => [r.metric_id, Number(r.actual)]));
    expect(await prog(u.aabh)).toMatchObject({ [contacted]: 1, [followups]: 1, [onboarded]: 0 });
    expect(await prog(u.rohan)).toMatchObject({ [onboarded]: 1, [contacted]: 0 });
    expect(await prog(u.ankith)).toMatchObject({ [catalogues]: 1 });
    expect(await as(db, u.ankith).rows(`select * from brand_events where user_id <> $1`, [u.ankith])).toHaveLength(0);
  });
});

describe("anonymous", () => {
  it("anonymous visitors get nothing", async () => {
    for (const t of ["brands", "brand_lists", "brand_stage_history", "partner_credentials", "credential_access_log"]) {
      await denied(() => as(db, null).rows(`select * from ${t}`));
    }
    await denied(() => as(db, null).rows(`select * from catalogue_queue()`));
  });
});
