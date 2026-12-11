// Business Relations rework: one owner per brand (personal lists), adding onboarded brands
// directly with every field required, and catalogue rows (Done / Not done, App integration).
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"br" | "ops" | "tech", string>;
const u = {} as Record<"admin" | "brHead" | "ankith" | "rohan" | "ops" | "dev", string>;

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
const addOnboarded = (who: string, owner: string, name: string, overrides: Record<string, unknown> = {}) => {
  const a = { name, owner, category: "women", contact: "Meera", area: "Jubilee Hills", map: "https://maps.google.com/x", on: "2026-12-01",
    agreement: "Signed", commission: 18, done: false, app: true,
    ownerName: "Ravi Kumar", ownerPhone: "98480 11111", ownerEmail: "ravi.kumar@gmail.com", ...overrides };
  return as(db, who).rows<{ id: string }>(
    `select add_onboarded_brand($1, $2, $3::brand_category, $4, $5, $6, $7::date, $8, $9, $10, $11, $12, $13, $14) as id`,
    [a.name, a.owner, a.category, a.contact, a.area, a.map, a.on, a.agreement, a.commission, a.done, a.app, a.ownerName, a.ownerPhone, a.ownerEmail]);
};

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  d.br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  d.ops = await createDepartment(db, "Operations");
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  await asOwner(db, `update departments set catalogue_team = true where id = $1`, [d.ops]);
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.brHead = await createUser(db, { email: "brhead@snazzl.in", department: d.br, head: true });
  u.ankith = await createUser(db, { email: "ankith@snazzl.in", name: "Ankith", department: d.br });
  u.rohan = await createUser(db, { email: "rohan@snazzl.in", name: "Rohan", department: d.br });
  u.ops = await createUser(db, { email: "ops@snazzl.in", department: d.ops });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
});

describe("one owner per brand", () => {
  it("a member gets their own personal list, created once", async () => {
    const a = await listFor(u.ankith, u.ankith);
    expect(await listFor(u.ankith, u.ankith)).toBe(a);
    const members = await asOwner<{ user_id: string }>(db, `select user_id from brand_list_members where list_id = $1`, [a]);
    expect(members).toEqual([{ user_id: u.ankith }]);
  });
  it("members add only for themselves; the head adds for anyone in BR", async () => {
    await denied(() => listFor(u.ankith, u.rohan));
    expect(await listFor(u.brHead, u.rohan)).toBeTruthy();
    await denied(() => listFor(u.brHead, u.dev)); // not in Business Relations
    await denied(() => listFor(u.dev, u.dev));
  });
  it("an owner's brands are theirs alone", async () => {
    await as(db, u.ankith).affected(`insert into brands (list_id, name) values ($1, 'Kalki Fashion')`, [await listFor(u.ankith, u.ankith)]);
    expect(await as(db, u.ankith).rows(`select id from brands`)).toHaveLength(1);
    expect(await as(db, u.rohan).rows(`select id from brands`)).toHaveLength(0);
    expect(await as(db, u.brHead).rows(`select id from brands`)).toHaveLength(1);
  });
});

describe("adding an onboarded brand directly", () => {
  it("every field is required", async () => {
    for (const k of ["contact", "area", "map", "agreement", "ownerName", "ownerPhone", "ownerEmail"]) await denied(() => addOnboarded(u.ankith, u.ankith, `X ${k}`, { [k]: " " }));
    await denied(() => addOnboarded(u.ankith, u.ankith, "X bad email", { ownerEmail: "not-an-email" }));
    for (const k of ["category", "commission", "done", "app"]) await denied(() => addOnboarded(u.ankith, u.ankith, `Y ${k}`, { [k]: null }));
  });
  it("creates the brand (onboarded, with history), its onboarded record and its partner record", async () => {
    const [{ id }] = await addOnboarded(u.ankith, u.ankith, "Biba Kids");
    const [b] = await as(db, u.ankith).rows<{ stage: string }>(`select stage from brands where id = $1`, [id]);
    expect(b.stage).toBe("onboarded");
    expect(await as(db, u.ankith).rows(`select remark from brand_stage_history where brand_id = $1`, [id])).toHaveLength(1);
    const [o] = await as(db, u.ankith).rows<{ commission_pct: string; app_integration: boolean }>(`select commission_pct, app_integration from onboarded_brands where brand_id = $1`, [id]);
    expect(Number(o.commission_pct)).toBe(18);
    expect(o.app_integration).toBe(true);
    expect(await asOwner(db, `select id from partner_credentials where brand_id = $1`, [id])).toHaveLength(1);
  });
  it("members can't add for someone else, names stay unique, other departments can't add", async () => {
    await denied(() => addOnboarded(u.ankith, u.rohan, "Not mine"));
    await denied(() => addOnboarded(u.rohan, u.rohan, " biba kids "));
    await denied(() => addOnboarded(u.dev, u.dev, "Dev brand"));
    expect(await addOnboarded(u.brHead, u.rohan, "Rohan's Pick")).toHaveLength(1);
  });
});

describe("catalogues", () => {
  it("members see their own catalogue rows; the head and Operations see all; others none", async () => {
    const names = async (who: string) => (await as(db, who).rows<{ brand_name: string }>(`select brand_name from catalogue_rows() order by brand_name`)).map((r) => r.brand_name);
    expect(await names(u.ankith)).toEqual(["Biba Kids"]);
    expect(await names(u.rohan)).toEqual(["Rohan's Pick"]);
    expect(await names(u.brHead)).toEqual(["Biba Kids", "Rohan's Pick"]);
    expect(await names(u.ops)).toEqual(["Biba Kids", "Rohan's Pick"]);
    expect(await names(u.dev)).toEqual([]);
  });
  it("catalogue is Done / Not done and app integration Yes / No; done makes the partner ready", async () => {
    const [{ id }] = await asOwner<{ id: string }>(db, `select id from brands where name = 'Biba Kids'`);
    await as(db, u.ankith).rows(`select set_catalogue($1, true, false)`, [id]);
    const [r] = await as(db, u.ankith).rows<{ catalogue_done: boolean; app_integration: boolean }>(`select catalogue_done, app_integration from catalogue_rows() where brand_id = $1`, [id]);
    expect(r).toEqual({ catalogue_done: true, app_integration: false });
    const [c] = await asOwner<{ status: string }>(db, `select status from partner_credentials where brand_id = $1`, [id]);
    expect(c.status).toBe("ready_to_onboard");
    await as(db, u.ops).rows(`select set_catalogue($1, false, true)`, [id]); // Operations can update too
  });
  it("people outside can't change a catalogue", async () => {
    const [{ id }] = await asOwner<{ id: string }>(db, `select id from brands where name = 'Biba Kids'`);
    await denied(() => as(db, u.rohan).rows(`select set_catalogue($1, true, true)`, [id]));
    await denied(() => as(db, u.dev).rows(`select set_catalogue($1, true, true)`, [id]));
  });
});

describe("partner records survive a brand wipe", () => {
  it("deleting brands keeps partner records, passwords and their names; re-onboarding relinks", async () => {
    const techHead = await createUser(db, { email: "th2@snazzl.in", department: d.tech, head: true });
    const [{ id: brand }] = await asOwner<{ id: string }>(db, `select id from brands where name = 'Biba Kids'`);
    const [{ id: cred }] = await asOwner<{ id: string }>(db, `select id from partner_credentials where brand_id = $1`, [brand]);
    await as(db, techHead).rows(`select set_partner_password($1, 'Keep#me1')`, [cred]);
    // The wipe (server key, like the real one).
    await asOwner(db, `delete from brands`);
    expect(await asOwner(db, `select id from brands`)).toHaveLength(0);
    expect(await asOwner(db, `select id from onboarded_brands`)).toHaveLength(0);
    const [c] = await as(db, techHead).rows<{ brand_id: string | null; brand_name: string; has_password: boolean }>(
      `select brand_id, brand_name, has_password from partner_credentials where id = $1`, [cred]);
    expect(c).toEqual({ brand_id: null, brand_name: "Biba Kids", has_password: true });
    expect((await as(db, techHead).rows<{ p: string }>(`select reveal_partner_password($1) as p`, [cred]))[0].p).toBe("Keep#me1");
    // Onboarding "Biba Kids" again links the kept record instead of making a second one.
    const [{ id: again }] = await addOnboarded(u.ankith, u.ankith, "Biba Kids");
    const rows = await asOwner<{ id: string; brand_id: string }>(db, `select id, brand_id from partner_credentials where lower(brand_name) = 'biba kids'`);
    expect(rows).toEqual([{ id: cred, brand_id: again }]);
  });
});
