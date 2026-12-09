// Profiles: directory fields everyone sees, date of birth only for self / Super Admin / own head.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const u = {} as Record<"admin" | "techHead" | "dev" | "dev2" | "mktHead" | "mktMember", string>;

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

const setDob = (who: string, target: string, dob: string) =>
  as(db, who).affected(`insert into profile_private (user_id, date_of_birth) values ($1, $2)
    on conflict (user_id) do update set date_of_birth = excluded.date_of_birth`, [target, dob]);
const readDob = (who: string, target: string) =>
  as(db, who).rows<{ date_of_birth: string }>(`select date_of_birth::text as date_of_birth from profile_private where user_id = $1`, [target]);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  const tech = await createDepartment(db, "Technology", { usesProjects: true });
  const mkt = await createDepartment(db, "Marketing");
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: tech });
  u.dev2 = await createUser(db, { email: "dev2@snazzl.in", department: tech });
  u.mktHead = await createUser(db, { email: "mh@snazzl.in", department: mkt, head: true });
  u.mktMember = await createUser(db, { email: "mm@snazzl.in", department: mkt });
});

describe("directory fields", () => {
  it("a person fills in their own profile", async () => {
    expect(await as(db, u.dev).affected(
      `update profiles set full_name = 'Dev One', job_title = 'Frontend Developer', work_phone = '+91 98765 43210',
         bio = 'Builds the dashboard.', profile_completed_at = now() where id = $1`, [u.dev])).toBe(1);
  });
  it("everyone in the company can read it", async () => {
    const [p] = await as(db, u.mktMember).rows<{ job_title: string; work_phone: string }>(
      `select job_title, work_phone from profiles where id = $1`, [u.dev]);
    expect(p).toEqual({ job_title: "Frontend Developer", work_phone: "+91 98765 43210" });
  });
  it("nobody edits someone else's profile, except the Super Admin", async () => {
    await denied(() => as(db, u.dev2).affected(`update profiles set job_title = 'Intern' where id = $1`, [u.dev]));
    await denied(() => as(db, u.techHead).affected(`update profiles set job_title = 'Intern' where id = $1`, [u.dev]));
    expect(await as(db, u.admin).affected(`update profiles set job_title = 'Senior Frontend Developer' where id = $1`, [u.dev])).toBe(1);
  });
  it("rejects bad values: letters in the phone, an outside photo link, a very long bio", async () => {
    await denied(() => as(db, u.dev).affected(`update profiles set work_phone = 'call me' where id = $1`, [u.dev]));
    await denied(() => as(db, u.dev).affected(`update profiles set avatar_url = 'https://evil.example/x.png' where id = $1`, [u.dev]));
    await denied(() => as(db, u.dev).affected(`update profiles set bio = repeat('a', 301) where id = $1`, [u.dev]));
  });
  it("accepts our own photo route and Google photos", async () => {
    expect(await as(db, u.dev).affected(`update profiles set avatar_url = $2 where id = $1`, [u.dev, `/api/avatar/${u.dev}?v=1700000000000`])).toBe(1);
    expect(await as(db, u.dev2).affected(`update profiles set avatar_url = 'https://lh3.googleusercontent.com/a/abc' where id = $1`, [u.dev2])).toBe(1);
  });
  it("a person still cannot make themselves Super Admin through their profile", async () => {
    await denied(() => as(db, u.dev).affected(`update profiles set is_super_admin = true where id = $1`, [u.dev]));
  });
});

describe("date of birth is private", () => {
  it("a person saves their own date of birth", async () => {
    expect(await setDob(u.dev, u.dev, "1998-03-14")).toBe(1);
    expect(await readDob(u.dev, u.dev)).toEqual([{ date_of_birth: "1998-03-14" }]);
  });
  it("their head and the Super Admin can read it", async () => {
    expect(await readDob(u.techHead, u.dev)).toHaveLength(1);
    expect(await readDob(u.admin, u.dev)).toHaveLength(1);
  });
  it("teammates and other departments' heads cannot", async () => {
    expect(await readDob(u.dev2, u.dev)).toHaveLength(0);
    expect(await readDob(u.mktHead, u.dev)).toHaveLength(0);
    expect(await readDob(u.mktMember, u.dev)).toHaveLength(0);
  });
  it("nobody sets someone else's date of birth, except the Super Admin", async () => {
    await denied(() => setDob(u.dev2, u.dev, "1990-01-01"));
    await denied(() => setDob(u.techHead, u.dev, "1990-01-01"));
    expect(await setDob(u.admin, u.dev2, "1995-07-02")).toBe(1);
  });
  it("rejects impossible dates", async () => {
    await denied(() => setDob(u.mktMember, u.mktMember, "2030-01-01"));
    await denied(() => setDob(u.mktMember, u.mktMember, "1900-01-01"));
  });
  it("only the Super Admin deletes it", async () => {
    await denied(() => as(db, u.dev).affected(`delete from profile_private where user_id = $1`, [u.dev]));
    expect(await as(db, u.admin).affected(`delete from profile_private where user_id = $1`, [u.dev2])).toBe(1);
  });
});
