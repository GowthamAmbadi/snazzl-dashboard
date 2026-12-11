// "Move to onboarded" from Brand acquisition (one step, every detail required) and the BR
// head's "Move back to leads" for mistakes.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"br" | "ops" | "tech", string>;
const u = {} as Record<"admin" | "brHead" | "ankith" | "rohan" | "techHead" | "dev", string>;
let kalki: string;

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

const listFor = async (who: string, owner: string) =>
  (await as(db, who).rows<{ id: string }>(`select brand_list_for_owner($1) as id`, [owner]))[0].id;

async function addLead(owner: string, name: string) {
  const list = await listFor(owner, owner);
  return (await as(db, owner).rows<{ id: string }>(
    `insert into brands (list_id, name, lead_name, phone, location) values ($1, $2, 'Meera', '98450 00000', 'Jubilee Hills') returning id`, [list, name]))[0].id;
}

const onboard = (who: string, brand: string, o: Record<string, unknown> = {}) => {
  const a = { category: "women", contact: "Meera", area: "Jubilee Hills", map: "https://maps.google.com/x", on: "2026-12-01",
    agreement: "Signed", commission: 18, done: false, app: true,
    ownerName: "Ravi Kumar", ownerPhone: "98480 11111", ownerEmail: "Ravi.Kumar@Gmail.com", remark: "", ...o };
  return as(db, who).rows(
    `select onboard_brand($1, $2::brand_category, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [brand, a.category, a.contact, a.area, a.map, a.on, a.agreement, a.commission, a.done, a.app, a.ownerName, a.ownerPhone, a.ownerEmail, a.remark]);
};
const stage = async (brand: string) => (await asOwner<{ stage: string }>(db, `select stage from brands where id = $1`, [brand]))[0].stage;
const onboardedEvents = async (brand: string) =>
  asOwner<{ user_id: string }>(db, `select user_id from brand_events where brand_id = $1 and kind = 'onboarded'`, [brand]);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  d.br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  d.ops = await createDepartment(db, "Operations");
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.brHead = await createUser(db, { email: "brhead@snazzl.in", department: d.br, head: true });
  u.ankith = await createUser(db, { email: "ankith@snazzl.in", name: "Ankith", department: d.br });
  u.rohan = await createUser(db, { email: "rohan@snazzl.in", name: "Rohan", department: d.br });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: d.tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  kalki = await addLead(u.ankith, "Kalki Fashion");
  await as(db, u.ankith).rows(`select change_brand_stage($1, 'documents_to_be_signed', 'Sending the agreement')`, [kalki]);
});

describe("moving a lead to onboarded", () => {
  it("every field is required, and commission must be 0–100", async () => {
    for (const k of ["contact", "area", "map", "agreement", "ownerName", "ownerPhone", "ownerEmail"]) await denied(() => onboard(u.ankith, kalki, { [k]: " " }));
    await denied(() => onboard(u.ankith, kalki, { ownerEmail: "ravi at gmail" }));
    await denied(() => onboard(u.ankith, kalki, { commission: 140 }));
    await denied(() => onboard(u.ankith, kalki, { category: null }));
    expect(await stage(kalki)).toBe("documents_to_be_signed");
  });
  it("only people who can see the lead can move it", async () => {
    await denied(() => onboard(u.rohan, kalki));
    await denied(() => onboard(u.dev, kalki));
    await denied(() => onboard(u.techHead, kalki));
  });
  it("the owner moves it: stage, history, onboarded record, partner record and target, in one step", async () => {
    await onboard(u.ankith, kalki, { done: true, remark: "Agreement signed" });
    expect(await stage(kalki)).toBe("onboarded");
    const h = await as(db, u.ankith).rows<{ old_stage: string; new_stage: string; remark: string }>(
      `select old_stage, new_stage, remark from brand_stage_history where brand_id = $1 order by changed_at desc limit 1`, [kalki]);
    expect(h[0]).toEqual({ old_stage: "documents_to_be_signed", new_stage: "onboarded", remark: "Agreement signed" });
    const [o] = await as(db, u.ankith).rows<{ category: string; commission_pct: string; catalogue_status: string; app_integration: boolean; onboarded_on: string }>(
      `select category, commission_pct, catalogue_status, app_integration, onboarded_on::text from onboarded_brands where brand_id = $1`, [kalki]);
    expect(o).toEqual({ category: "women", commission_pct: "18.00", catalogue_status: "done", app_integration: true, onboarded_on: "2026-12-01" });
    const [own] = await as(db, u.ankith).rows(`select owner_name, owner_phone, owner_email from onboarded_brands where brand_id = $1`, [kalki]);
    expect(own).toEqual({ owner_name: "Ravi Kumar", owner_phone: "98480 11111", owner_email: "ravi.kumar@gmail.com" });
    const [c] = await as(db, u.techHead).rows<{ brand_name: string; status: string; phone: string }>(
      `select brand_name, status, phone from partner_credentials where brand_id = $1`, [kalki]);
    expect(c).toEqual({ brand_name: "Kalki Fashion", status: "ready_to_onboard", phone: "98450 00000" });
    expect(await onboardedEvents(kalki)).toEqual([{ user_id: u.ankith }]);
  });
  it("it can't be moved twice", async () => {
    await denied(() => onboard(u.ankith, kalki));
  });
  it("when the head moves a member's lead, the member gets the target credit", async () => {
    const biba = await addLead(u.rohan, "Biba Kids");
    await onboard(u.brHead, biba);
    expect(await onboardedEvents(biba)).toEqual([{ user_id: u.rohan }]);
    expect(await as(db, u.rohan).rows(`select catalogue_done from catalogue_rows() where brand_name = 'Biba Kids'`)).toHaveLength(1);
  });
  it("a brand that denied the partnership needs its stage changed first", async () => {
    const no = await addLead(u.ankith, "Nope Wear");
    await as(db, u.ankith).rows(`select change_brand_stage($1, 'denied_partnership', 'Not interested')`, [no]);
    await denied(() => onboard(u.ankith, no));
  });
});

describe("owner details on onboarded brands", () => {
  it("the team edits them; the email must look like an email", async () => {
    expect(await as(db, u.ankith).affected(`update onboarded_brands set owner_name = 'Ravi K', owner_email = 'ravi@kalki.in' where brand_id = $1`, [kalki])).toBe(1);
    await denied(() => as(db, u.ankith).affected(`update onboarded_brands set owner_email = 'ravi' where brand_id = $1`, [kalki]));
    expect(await as(db, u.dev).rows(`select owner_email from onboarded_brands`)).toHaveLength(0);
  });
});

describe("moving back to leads (mistakes)", () => {
  it("only the BR head and Super Admins can, with a reason", async () => {
    await denied(() => as(db, u.ankith).rows(`select move_brand_back_to_leads($1, 'oops')`, [kalki]));
    await denied(() => as(db, u.techHead).rows(`select move_brand_back_to_leads($1, 'oops')`, [kalki]));
    await denied(() => as(db, u.brHead).rows(`select move_brand_back_to_leads($1, '  ')`, [kalki]));
  });
  it("restores the earlier stage, removes the onboarded record and target, keeps the history", async () => {
    const [r] = await as(db, u.brHead).rows<{ s: string }>(`select move_brand_back_to_leads($1, 'Moved by mistake') as s`, [kalki]);
    expect(r.s).toBe("documents_to_be_signed");
    expect(await stage(kalki)).toBe("documents_to_be_signed");
    expect(await asOwner(db, `select id from onboarded_brands where brand_id = $1`, [kalki])).toHaveLength(0);
    expect(await onboardedEvents(kalki)).toHaveLength(0);
    const h = await asOwner<{ new_stage: string }>(db, `select new_stage from brand_stage_history where brand_id = $1 order by changed_at`, [kalki]);
    expect(h.map((x) => x.new_stage)).toEqual(["documents_to_be_signed", "onboarded", "documents_to_be_signed"]);
    // The untouched partner record is removed.
    expect(await asOwner(db, `select id from partner_credentials where brand_name = 'Kalki Fashion'`)).toHaveLength(0);
  });
  it("a partner record Technology worked on is kept and linked again on re-onboarding", async () => {
    await onboard(u.ankith, kalki);
    const [c] = await asOwner<{ id: string }>(db, `select id from partner_credentials where brand_id = $1`, [kalki]);
    await as(db, u.techHead).rows(`select set_partner_password($1, 'S3cret')`, [c.id]);
    await as(db, u.admin).rows(`select move_brand_back_to_leads($1, 'Paused')`, [kalki]);
    expect(await asOwner(db, `select brand_id from partner_credentials where id = $1`, [c.id])).toEqual([{ brand_id: null }]);
    await onboard(u.ankith, kalki);
    expect(await asOwner(db, `select brand_id from partner_credentials where id = $1`, [c.id])).toEqual([{ brand_id: kalki }]);
    expect(await asOwner(db, `select id from partner_credentials where brand_name = 'Kalki Fashion'`)).toHaveLength(1);
  });
  it("a brand that isn't onboarded can't be moved back", async () => {
    const lead = await addLead(u.ankith, "Fresh Lead");
    await denied(() => as(db, u.brHead).rows(`select move_brand_back_to_leads($1, 'x')`, [lead]));
  });
});
