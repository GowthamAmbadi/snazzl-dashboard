// Deleting a brand: BR head and Super Admins only, with a reason; everything about the brand
// goes except its partner record; a copy is kept in the audit log; history stays protected
// for every other brand.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const u = {} as Record<"admin" | "brHead" | "ankith" | "techHead", string>;
let kalki: string;
let biba: string;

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

const add = async (name: string) => (await as(db, u.ankith).rows<{ id: string }>(
  `select add_onboarded_brand($1, $2, 'women', 'Meera', 'Jubilee Hills', 'https://maps.google.com/x', '2026-12-01', 'Signed', 18, false, true,
     'Ravi Kumar', '98480 11111', 'ravi@gmail.com') as id`, [name, u.ankith]))[0].id;
const count = async (table: string, brand: string) => (await asOwner<{ n: number }>(db, `select count(*)::int as n from ${table} where brand_id = $1`, [brand]))[0].n;

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  const br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  const tech = await createDepartment(db, "Technology", { usesProjects: true });
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.brHead = await createUser(db, { email: "brhead@snazzl.in", department: br, head: true });
  u.ankith = await createUser(db, { email: "ankith@snazzl.in", department: br });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: tech, head: true });
  kalki = await add("Kalki Fashion");
  biba = await add("Biba Kids");
});

describe("deleting a brand", () => {
  it("members and other departments can't; a reason is required", async () => {
    await denied(() => as(db, u.ankith).rows(`select delete_brand($1, 'dup')`, [kalki]));
    await denied(() => as(db, u.techHead).rows(`select delete_brand($1, 'dup')`, [kalki]));
    await denied(() => as(db, u.brHead).rows(`select delete_brand($1, '  ')`, [kalki]));
    expect(await count("onboarded_brands", kalki)).toBe(1);
  });
  it("the BR head deletes it with everything except the partner record", async () => {
    await as(db, u.brHead).rows(`select delete_brand($1, 'Duplicate entry')`, [kalki]);
    expect(await asOwner(db, `select id from brands where id = $1`, [kalki])).toHaveLength(0);
    for (const t of ["onboarded_brands", "brand_stage_history", "brand_events"]) expect(await count(t, kalki)).toBe(0);
    const p = await asOwner<{ brand_id: string | null; brand_name: string }>(db, `select brand_id, brand_name from partner_credentials where brand_name = 'Kalki Fashion'`);
    expect(p).toEqual([{ brand_id: null, brand_name: "Kalki Fashion" }]);
  });
  it("a copy, the reason and who deleted it are in the audit log", async () => {
    const [a] = await asOwner<{ actor_id: string; before: { brand: { name: string }; onboarded: { owner_name: string }; history: unknown[] }; after: { reason: string } }>(
      db, `select actor_id, before, after from audit_log where table_name = 'brands' and action = 'delete' and row_id = $1`, [kalki]);
    expect(a.actor_id).toBe(u.brHead);
    expect(a.before.brand.name).toBe("Kalki Fashion");
    expect(a.before.onboarded.owner_name).toBe("Ravi Kumar");
    expect(a.before.history).toHaveLength(1);
    expect(a.after.reason).toBe("Duplicate entry");
  });
  it("stage history of other brands stays protected", async () => {
    await denied(() => as(db, u.admin).affected(`delete from brand_stage_history where brand_id = $1`, [biba]));
    await denied(() => as(db, u.admin).affected(`delete from brands where id = $1`, [biba]));
    expect(await count("brand_stage_history", biba)).toBe(1);
  });
  it("a Super Admin can delete too; the same name can be added again later", async () => {
    await as(db, u.admin).rows(`select delete_brand($1, 'Closed down')`, [biba]);
    expect(await asOwner(db, `select id from brands where id = $1`, [biba])).toHaveLength(0);
    expect(await add("Kalki Fashion")).toBeTruthy();
  });
});
