// MOU documents on onboarded brands: stored under the brand's folder, recorded with who
// uploaded it and when, visible and replaceable only by people who see the brand.
// (Storage itself isn't in the test database; its policies use the same can_view_brand rule.)
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const u = {} as Record<"admin" | "brHead" | "ankith" | "rohan" | "dev", string>;
let brand: string;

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

const mou = () => asOwner<{ mou_path: string | null; mou_name: string; mou_uploaded_by: string | null; has_at: boolean }>(db,
  `select mou_path, mou_name, mou_uploaded_by, mou_uploaded_at is not null as has_at from onboarded_brands where brand_id = $1`, [brand]).then((r) => r[0]);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  const br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  const tech = await createDepartment(db, "Technology", { usesProjects: true });
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.brHead = await createUser(db, { email: "brhead@snazzl.in", department: br, head: true });
  u.ankith = await createUser(db, { email: "ankith@snazzl.in", department: br });
  u.rohan = await createUser(db, { email: "rohan@snazzl.in", department: br });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: tech });
  const [r] = await as(db, u.ankith).rows<{ id: string }>(
    `select add_onboarded_brand('Kalki Fashion', $1, 'women', 'Meera', 'Jubilee Hills', 'https://maps.google.com/x', '2026-12-01', 'Signed', 18, false, true,
       'Ravi Kumar', '98480 11111', 'ravi@gmail.com') as id`, [u.ankith]);
  brand = r.id;
});

describe("MOU on an onboarded brand", () => {
  it("starts empty", async () => {
    expect(await mou()).toEqual({ mou_path: null, mou_name: "", mou_uploaded_by: null, has_at: false });
  });
  it("the owner records an upload; who and when are set by the database", async () => {
    expect(await as(db, u.ankith).affected(
      `update onboarded_brands set mou_path = $1 || '/1-mou.pdf', mou_name = 'Kalki MOU.pdf', mou_uploaded_by = $2 where brand_id = $1`, [brand, u.rohan])).toBe(1);
    expect(await mou()).toEqual({ mou_path: `${brand}/1-mou.pdf`, mou_name: "Kalki MOU.pdf", mou_uploaded_by: u.ankith, has_at: true });
  });
  it("the file must sit in the brand's own folder", async () => {
    await denied(() => as(db, u.ankith).affected(`update onboarded_brands set mou_path = 'someone-else/mou.pdf' where brand_id = $1`, [brand]));
  });
  it("other edits can't fake who uploaded it", async () => {
    await as(db, u.ankith).affected(`update onboarded_brands set agreement = 'Signed 1 Dec', mou_uploaded_by = $2, mou_name = 'x' where brand_id = $1`, [brand, u.rohan]);
    const m = await mou();
    expect(m.mou_uploaded_by).toBe(u.ankith);
    expect(m.mou_name).toBe("Kalki MOU.pdf");
  });
  it("only people who see the brand can replace it; the head can", async () => {
    expect(await as(db, u.rohan).affected(`update onboarded_brands set mou_path = $1 || '/2.pdf' where brand_id = $1`, [brand])).toBe(0);
    expect(await as(db, u.dev).affected(`update onboarded_brands set mou_path = $1 || '/2.pdf' where brand_id = $1`, [brand])).toBe(0);
    expect(await as(db, u.brHead).affected(`update onboarded_brands set mou_path = $1 || '/2-new.pdf', mou_name = 'New MOU.pdf' where brand_id = $1`, [brand])).toBe(1);
    expect((await mou()).mou_uploaded_by).toBe(u.brHead);
  });
  it("removing it clears the details", async () => {
    await as(db, u.admin).affected(`update onboarded_brands set mou_path = null where brand_id = $1`, [brand]);
    expect(await mou()).toEqual({ mou_path: null, mou_name: "", mou_uploaded_by: null, has_at: false });
  });
});
