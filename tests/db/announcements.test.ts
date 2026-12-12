// Announcements: who can post where, who sees what, notifications, reads/acknowledgements,
// reactions, expiry, "seen by" and reminders.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"tech" | "ops" | "br", string>;
const u = {} as Record<"admin" | "techHead" | "dev" | "dev2" | "ops" | "opsHead" | "br", string>;
let toAll: string;
let toTech: string;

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

const post = async (who: string, o: { title?: string; all?: boolean; depts?: string[]; ack?: boolean; expires?: string | null; pinned?: boolean } = {}) =>
  (await as(db, who).rows<{ id: string }>(
    `select post_announcement($1, 'Body text', $2, $3::uuid[], $4, $5::date, $6) as id`,
    [o.title ?? "Hello", o.all ?? false, o.depts ?? [], o.ack ?? false, o.expires ?? null, o.pinned ?? false]))[0].id;
const titles = async (who: string) => (await as(db, who).rows<{ title: string }>(`select title from announcements order by title`)).map((r) => r.title);
const unread = async (who: string) => (await as(db, who).rows<{ n: number }>(`select unread_announcements() as n`))[0].n;
const day = (offset: number) => asOwner<{ d: string }>(db, `select (public.today_ist() + $1::int)::text as d`, [offset]).then((r) => r[0].d);

beforeAll(async () => {
  db = await createDb();
  await asOwner(db, `update app_settings set company_domain = 'snazzl.in'`);
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  d.ops = await createDepartment(db, "Operations");
  d.br = await createDepartment(db, "Business Relations", { kind: "business_relations" });
  u.admin = await createUser(db, { email: "admin@snazzl.in", name: "Admin", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", name: "Tech Head", department: d.tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  u.dev2 = await createUser(db, { email: "dev2@snazzl.in", department: d.tech });
  u.ops = await createUser(db, { email: "ops@snazzl.in", department: d.ops });
  u.opsHead = await createUser(db, { email: "oh@snazzl.in", department: d.ops, head: true });
  u.br = await createUser(db, { email: "br@snazzl.in", department: d.br });
});

describe("posting", () => {
  it("a Super Admin posts to everyone; everyone else is notified, not the author", async () => {
    toAll = await post(u.admin, { title: "Office closed Friday", all: true });
    for (const who of [u.techHead, u.dev, u.ops, u.br]) {
      const n = await as(db, who).rows<{ title: string; link: string }>(`select title, link from notifications where kind = 'announcement'`);
      expect(n).toEqual([{ title: "📢 Office closed Friday", link: `/announcements#a-${toAll}` }]);
    }
    expect(await as(db, u.admin).rows(`select id from notifications where kind = 'announcement'`)).toHaveLength(0);
  });
  it("a head posts to their own department only, never to everyone or other departments", async () => {
    toTech = await post(u.techHead, { title: "Stand-up at 11", depts: [d.tech], ack: true });
    await denied(() => post(u.techHead, { title: "To all", all: true }));
    await denied(() => post(u.techHead, { title: "To ops", depts: [d.ops] }));
    await denied(() => post(u.techHead, { title: "Mixed", depts: [d.tech, d.ops] }));
  });
  it("members can't post; a title and an audience are required; no past expiry", async () => {
    await denied(() => post(u.dev, { depts: [d.tech] }));
    await denied(() => post(u.admin, { title: "  ", all: true }));
    await denied(() => post(u.admin, { title: "Nobody" }));
    await denied(async () => post(u.admin, { title: "Old", all: true, expires: await day(-1) }));
  });
  it("posts can't be written directly", async () => {
    await denied(() => as(db, u.admin).affected(`insert into announcements (title, audience_all) values ('Sneaky', true)`));
    await denied(() => as(db, u.admin).affected(`update announcements set title = 'x' where id = $1`, [toAll]));
  });
});

describe("who sees what", () => {
  it("department posts reach that department only (plus the author and Super Admins)", async () => {
    expect(await titles(u.dev)).toEqual(["Office closed Friday", "Stand-up at 11"]);
    expect(await titles(u.ops)).toEqual(["Office closed Friday"]);
    expect(await titles(u.opsHead)).toEqual(["Office closed Friday"]);
    expect(await titles(u.admin)).toEqual(["Office closed Friday", "Stand-up at 11"]);
    await denied(() => as(db, null).rows(`select * from announcements`));
  });
  it("the unread count drops as people open them", async () => {
    expect(await unread(u.dev)).toBe(2);
    expect(await unread(u.techHead)).toBe(1); // their own post doesn't count
    await as(db, u.dev).affected(`insert into announcement_reads (announcement_id) values ($1)`, [toAll]);
    expect(await unread(u.dev)).toBe(1);
  });
});

describe("reads and acknowledgements", () => {
  it("only your own, on posts you can see; times can't be backdated or cleared", async () => {
    await denied(() => as(db, u.ops).affected(`insert into announcement_reads (announcement_id) values ($1)`, [toTech]));
    await as(db, u.dev).affected(`insert into announcement_reads (announcement_id, user_id, seen_at) values ($1, $2, '2020-01-01')`, [toTech, u.dev2]);
    const [r] = await asOwner<{ user_id: string; old: boolean }>(db, `select user_id, seen_at < '2026-01-01' as old from announcement_reads where announcement_id = $1 and user_id <> $2`, [toTech, u.techHead]);
    expect(r).toEqual({ user_id: u.dev, old: false });
    expect(await as(db, u.dev).affected(`update announcement_reads set acknowledged_at = '2020-01-01' where announcement_id = $1`, [toTech])).toBe(1);
    const [a] = await asOwner<{ recent: boolean }>(db, `select acknowledged_at > now() - interval '1 minute' as recent from announcement_reads where announcement_id = $1 and user_id = $2`, [toTech, u.dev]);
    expect(a.recent).toBe(true);
    await as(db, u.dev).affected(`update announcement_reads set acknowledged_at = null where announcement_id = $1`, [toTech]);
    expect((await asOwner<{ ack: boolean }>(db, `select acknowledged_at is not null as ack from announcement_reads where announcement_id = $1 and user_id = $2`, [toTech, u.dev]))[0].ack).toBe(true);
    await denied(() => as(db, u.dev).affected(`delete from announcement_reads`));
  });
  it("the author and Super Admins see who has seen / acknowledged; others can't", async () => {
    const aud = await as(db, u.techHead).rows<{ user_id: string; acknowledged_at: string | null }>(`select * from announcement_audience($1)`, [toTech]);
    expect(aud.map((x) => x.user_id).sort()).toEqual([u.techHead, u.dev, u.dev2].sort());
    expect(aud.find((x) => x.user_id === u.dev)?.acknowledged_at).toBeTruthy();
    expect(aud.find((x) => x.user_id === u.dev2)?.acknowledged_at).toBeNull();
    expect(await as(db, u.admin).rows(`select * from announcement_audience($1)`, [toTech])).toHaveLength(3);
    await denied(() => as(db, u.dev).rows(`select * from announcement_audience($1)`, [toTech]));
    expect(await as(db, u.dev).rows(`select * from announcement_reads where announcement_id = $1`, [toTech])).toHaveLength(1);
  });
  it("reminders go to people who haven't acknowledged, once an hour", async () => {
    const [r] = await as(db, u.techHead).rows<{ n: number }>(`select remind_announcement($1) as n`, [toTech]);
    expect(r.n).toBe(1);
    expect(await as(db, u.dev2).rows(`select id from notifications where title like '🔔 Reminder:%'`)).toHaveLength(1);
    expect(await as(db, u.dev).rows(`select id from notifications where title like '🔔 Reminder:%'`)).toHaveLength(0);
    await denied(() => as(db, u.techHead).rows(`select remind_announcement($1)`, [toTech]));
    await denied(() => as(db, u.dev).rows(`select remind_announcement($1)`, [toAll]));
  });
});

describe("reactions", () => {
  it("your own, only 👍 🎉 ❤️, only on posts you can see", async () => {
    expect(await as(db, u.dev).affected(`insert into announcement_reactions (announcement_id, emoji) values ($1, '🎉')`, [toAll])).toBe(1);
    expect(await as(db, u.ops).affected(`insert into announcement_reactions (announcement_id, emoji) values ($1, '👍')`, [toAll])).toBe(1);
    await denied(() => as(db, u.dev).affected(`insert into announcement_reactions (announcement_id, emoji) values ($1, '😡')`, [toAll]));
    await denied(() => as(db, u.ops).affected(`insert into announcement_reactions (announcement_id, emoji) values ($1, '👍')`, [toTech]));
    await denied(() => as(db, u.dev).affected(`insert into announcement_reactions (announcement_id, user_id, emoji) values ($1, $2, '❤️')`, [toAll, u.ops]));
    expect(await as(db, u.br).rows(`select * from announcement_reactions where announcement_id = $1`, [toAll])).toHaveLength(2);
    expect(await as(db, u.dev).affected(`delete from announcement_reactions where announcement_id = $1`, [toAll])).toBe(1); // only their own
    expect(await asOwner(db, `select * from announcement_reactions where announcement_id = $1`, [toAll])).toHaveLength(1);
  });
});

describe("editing, pinning, expiry and deleting", () => {
  it("only the author and Super Admins edit and pin", async () => {
    await denied(() => as(db, u.dev).rows(`select update_announcement($1, 'x', 'y', false, null, false)`, [toTech]));
    await denied(() => as(db, u.opsHead).rows(`select pin_announcement($1, true)`, [toTech]));
    await as(db, u.techHead).rows(`select update_announcement($1, 'Stand-up at 11:30', 'Body text', true, null, false)`, [toTech]);
    await as(db, u.admin).rows(`select pin_announcement($1, true)`, [toTech]);
    const [a] = await asOwner<{ title: string; pinned: boolean; edited: boolean }>(db, `select title, pinned, edited_at is not null as edited from announcements where id = $1`, [toTech]);
    expect(a).toEqual({ title: "Stand-up at 11:30", pinned: true, edited: true });
  });
  it("expired posts no longer count as unread", async () => {
    const soon = await post(u.admin, { title: "Today only", all: true, expires: await day(0) });
    expect(await unread(u.br)).toBe(2);
    await asOwner(db, `update announcements set expires_on = public.today_ist() - 1 where id = $1`, [soon]);
    expect(await unread(u.br)).toBe(1);
  });
  it("only the author and Super Admins delete", async () => {
    expect(await as(db, u.dev).affected(`delete from announcements where id = $1`, [toTech])).toBe(0);
    expect(await as(db, u.opsHead).affected(`delete from announcements where id = $1`, [toTech])).toBe(0);
    expect(await as(db, u.techHead).affected(`delete from announcements where id = $1`, [toTech])).toBe(1);
    expect(await asOwner(db, `select * from announcement_reads where announcement_id = $1`, [toTech])).toHaveLength(0);
  });
  it("attachments are recorded only by managers, inside the post's folder", async () => {
    await denied(() => as(db, u.dev).rows(`select set_announcement_attachment($1::uuid, $1::text || '/a.pdf', 'a.pdf', 'application/pdf')`, [toAll]));
    await denied(() => as(db, u.admin).rows(`select set_announcement_attachment($1::uuid, 'elsewhere/a.pdf', 'a.pdf', 'application/pdf')`, [toAll]));
    await as(db, u.admin).rows(`select set_announcement_attachment($1::uuid, $1::text || '/a.pdf', 'Policy.pdf', 'application/pdf')`, [toAll]);
    expect((await as(db, u.dev).rows<{ attachment_name: string }>(`select attachment_name from announcements where id = $1`, [toAll]))[0].attachment_name).toBe("Policy.pdf");
  });
});
