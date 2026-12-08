// Phase 2 permission matrix: KPIs, weekly targets, activity, meetings, Google tokens.
import { beforeAll, describe, expect, it } from "vitest";
import { as, asOwner, asService, createDb, createDepartment, createUser, type Db } from "./harness";

let db: Db;
const d = {} as Record<"tech" | "mkt" | "fin", string>;
const u = {} as Record<"admin" | "techHead" | "dev" | "dev2" | "mktHead" | "mktMember" | "finClerk", string>;
let project: string;
let deptKpi: string;
let autoKpi: string;
let manualMetric: string;
let autoMetric: string;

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
  d.tech = await createDepartment(db, "Technology", { usesProjects: true });
  d.mkt = await createDepartment(db, "Marketing");
  d.fin = await createDepartment(db, "Finance");
  u.admin = await createUser(db, { email: "admin@snazzl.in", superAdmin: true });
  u.techHead = await createUser(db, { email: "th@snazzl.in", department: d.tech, head: true });
  u.dev = await createUser(db, { email: "dev@snazzl.in", department: d.tech });
  u.dev2 = await createUser(db, { email: "dev2@snazzl.in", department: d.tech });
  u.mktHead = await createUser(db, { email: "mh@snazzl.in", department: d.mkt, head: true });
  u.mktMember = await createUser(db, { email: "mm@snazzl.in", department: d.mkt });
  u.finClerk = await createUser(db, { email: "fc@snazzl.in", department: d.fin, finance: true });

  const th = as(db, u.techHead);
  project = (await th.rows<{ id: string }>(`insert into projects (department_id, name) values ($1, 'P') returning id`, [d.tech]))[0].id;
  // Two tasks finished this week by dev: L done on time, S done late.
  await th.rows(`insert into tasks (department_id, project_id, title, assignee_id, effort, status, due_date)
                 values ($1, $2, 'On time', $3, 'L', 'done', public.today_ist() + 1),
                        ($1, $2, 'Late', $3, 'S', 'done', public.today_ist() - 3),
                        ($1, $2, 'Open', $4, 'M', 'todo', null)`, [d.tech, project, u.dev, u.dev2]);
});

describe("KPIs", () => {
  it("a KPI cannot be saved without its written definition", async () => {
    await denied(() => as(db, u.mktHead).rows(
      `insert into kpis (department_id, name, target, what_is_counted, formula, period_definition)
       values ($1, 'Leads', 100, 'leads', '', 'month')`, [d.mkt]));
    await denied(() => as(db, u.mktHead).rows(
      `insert into kpis (department_id, name, target, what_is_counted, formula, period_definition)
       values ($1, 'Leads', 100, '  ', 'count', 'month')`, [d.mkt]));
  });

  it("heads create KPIs only in their own department", async () => {
    deptKpi = (await as(db, u.mktHead).rows<{ id: string }>(
      `insert into kpis (department_id, name, target, what_is_counted, formula, period_definition)
       values ($1, 'Deals signed', 10, 'count of signed deals', 'count', 'calendar month') returning id`, [d.mkt]))[0].id;
    expect(deptKpi).toBeTruthy();
    await denied(() => as(db, u.techHead).rows(
      `insert into kpis (department_id, name, target, what_is_counted, formula, period_definition)
       values ($1, 'X', 1, 'x', 'x', 'x')`, [d.mkt]));
    await denied(() => as(db, u.dev).rows(
      `insert into kpis (department_id, name, target, what_is_counted, formula, period_definition)
       values ($1, 'X', 1, 'x', 'x', 'x')`, [d.tech]));
  });

  it("a person KPI must belong to someone in the department", async () => {
    await denied(() => as(db, u.techHead).rows(
      `insert into kpis (department_id, scope, owner_id, name, target, what_is_counted, formula, period_definition)
       values ($1, 'person', $2, 'X', 1, 'x', 'x', 'x')`, [d.tech, u.mktMember]));
    autoKpi = (await as(db, u.techHead).rows<{ id: string }>(
      `insert into kpis (department_id, scope, owner_id, name, target, period, source, what_is_counted, formula, period_definition)
       values ($1, 'person', $2, 'Tasks done', 5, 'weekly', 'tasks_completed', 'tasks marked done', 'count', 'Mon-Sun') returning id`,
      [d.tech, u.dev]))[0].id;
  });

  it("only the Super Admin and the department head can see KPIs (never team members or Finance)", async () => {
    expect(await as(db, u.mktHead).rows(`select id from kpis`)).toHaveLength(1);
    expect(await as(db, u.techHead).rows(`select id from kpis`)).toHaveLength(1);
    expect(await as(db, u.admin).rows(`select id from kpis`)).toHaveLength(2);
    for (const who of [u.dev, u.mktMember, u.finClerk]) {
      expect(await as(db, who).rows(`select id from kpis`)).toHaveLength(0);
      expect(await as(db, who).rows(`select * from kpi_series()`)).toHaveLength(0);
    }
  });

  it("manual actuals: right period boundary, only for manual KPIs, only by the head", async () => {
    const mh = as(db, u.mktHead);
    await denied(() => mh.rows(`insert into kpi_values (kpi_id, period_start, actual) values ($1, date_trunc('month', current_date)::date + 3, 4)`, [deptKpi]));
    expect(await mh.affected(`insert into kpi_values (kpi_id, period_start, actual) values ($1, date_trunc('month', public.today_ist())::date, 7)`, [deptKpi])).toBe(1);
    await denied(() => as(db, u.techHead).rows(`insert into kpi_values (kpi_id, period_start, actual) values ($1, public.week_start(public.today_ist()), 4)`, [autoKpi]));
    await denied(() => as(db, u.mktMember).rows(`insert into kpi_values (kpi_id, period_start, actual) values ($1, date_trunc('month', public.today_ist())::date - interval '1 month', 4)`, [deptKpi]));
  });

  it("automatic KPIs are calculated from tasks", async () => {
    const rows = await as(db, u.techHead).rows<{ kpi_id: string; period_start: string; actual: string }>(
      `select * from kpi_series($1, 2)`, [d.tech]);
    const current = rows.filter((r) => r.kpi_id === autoKpi).at(-1)!;
    expect(Number(current.actual)).toBe(2);
    const mine = await as(db, u.mktHead).rows<{ actual: string }>(`select * from kpi_series($1, 1)`, [d.mkt]);
    expect(Number(mine[0].actual)).toBe(7);
  });

  it("on-time % and effort delivered", async () => {
    const th = as(db, u.techHead);
    const mk = async (source: string) => (await th.rows<{ id: string }>(
      `insert into kpis (department_id, name, target, period, source, what_is_counted, formula, period_definition)
       values ($1, $2::text, 90, 'weekly', $3::kpi_source, 'x', 'x', 'x') returning id`, [d.tech, source, source]))[0].id;
    const onTime = await mk("on_time_pct");
    const effort = await mk("effort_delivered");
    const rows = await th.rows<{ kpi_id: string; actual: string }>(`select * from kpi_series($1, 1)`, [d.tech]);
    expect(Number(rows.find((r) => r.kpi_id === onTime)!.actual)).toBe(50);
    expect(Number(rows.find((r) => r.kpi_id === effort)!.actual)).toBe(4);
  });
});

describe("weekly targets and activity", () => {
  it("heads define metrics for their department only", async () => {
    manualMetric = (await as(db, u.techHead).rows<{ id: string }>(
      `insert into target_metrics (department_id, key, label, source, default_target) values ($1, 'demos', 'Demos given', 'manual', 3) returning id`, [d.tech]))[0].id;
    autoMetric = (await as(db, u.techHead).rows<{ id: string }>(
      `insert into target_metrics (department_id, key, label, source, default_target) values ($1, 'tasks', 'Tasks done', 'tasks_completed', 4) returning id`, [d.tech]))[0].id;
    await denied(() => as(db, u.mktHead).rows(`insert into target_metrics (department_id, key, label) values ($1, 'x', 'X')`, [d.tech]));
    await denied(() => as(db, u.dev).rows(`insert into target_metrics (department_id, key, label) values ($1, 'y', 'Y')`, [d.tech]));
    expect(await as(db, u.dev).rows(`select id from target_metrics`)).toHaveLength(2);
    expect(await as(db, u.mktMember).rows(`select id from target_metrics`)).toHaveLength(0);
  });

  it("the head sets weekly targets (Mondays only) for members of the department", async () => {
    const th = as(db, u.techHead);
    expect(await th.affected(`insert into weekly_targets (user_id, metric_id, week_start, target) values ($1, $2, public.week_start(public.today_ist()), 5)`, [u.dev, manualMetric])).toBe(1);
    await denied(() => th.rows(`insert into weekly_targets (user_id, metric_id, week_start, target) values ($1, $2, public.week_start(public.today_ist()) + 1, 5)`, [u.dev2, manualMetric]));
    await denied(() => th.rows(`insert into weekly_targets (user_id, metric_id, week_start, target) values ($1, $2, public.week_start(public.today_ist()), 5)`, [u.mktMember, manualMetric]));
    await denied(() => as(db, u.dev).rows(`insert into weekly_targets (user_id, metric_id, week_start, target) values ($1, $2, public.week_start(public.today_ist()) - 7, 1)`, [u.dev, manualMetric]));
    await denied(() => as(db, u.mktHead).rows(`insert into weekly_targets (user_id, metric_id, week_start, target) values ($1, $2, public.week_start(public.today_ist()) - 7, 1)`, [u.dev, manualMetric]));
  });

  it("people log their own activity for manual metrics only", async () => {
    const dev = as(db, u.dev);
    expect(await dev.affected(`insert into activity_logs (metric_id, quantity) values ($1, 2)`, [manualMetric])).toBe(1);
    await denied(() => dev.rows(`insert into activity_logs (user_id, metric_id) values ($1, $2)`, [u.dev2, manualMetric]));
    await denied(() => dev.rows(`insert into activity_logs (metric_id) values ($1)`, [autoMetric]));
    await denied(() => dev.rows(`insert into activity_logs (metric_id, occurred_on) values ($1, public.today_ist() + 2)`, [manualMetric]));
    await denied(() => as(db, u.mktMember).rows(`insert into activity_logs (metric_id) values ($1)`, [manualMetric]));
    expect(await as(db, u.dev2).rows(`select * from activity_logs`)).toHaveLength(0);
    expect(await as(db, u.techHead).rows(`select * from activity_logs`)).toHaveLength(1);
  });

  it("progress: members see only their own rows; heads see the department", async () => {
    type Row = { user_id: string; metric_id: string; target: number; target_is_default: boolean; actual: string };
    const mine = await as(db, u.dev).rows<Row>(`select * from weekly_target_progress(public.today_ist())`);
    expect(new Set(mine.map((r) => r.user_id))).toEqual(new Set([u.dev]));
    const manual = mine.find((r) => r.metric_id === manualMetric)!;
    expect([manual.target, Number(manual.actual), manual.target_is_default]).toEqual([5, 2, false]);
    const auto = mine.find((r) => r.metric_id === autoMetric)!;
    expect([auto.target, Number(auto.actual), auto.target_is_default]).toEqual([4, 2, true]);
    const head = await as(db, u.techHead).rows<Row>(`select * from weekly_target_progress(public.today_ist())`);
    expect(new Set(head.map((r) => r.user_id)).size).toBe(3); // head, dev, dev2
    expect(await as(db, u.mktHead).rows(`select * from weekly_target_progress(public.today_ist(), $1)`, [d.tech])).toHaveLength(0);
  });
});

describe("meetings", () => {
  it("team members cannot schedule meetings", async () => {
    await denied(() => as(db, u.dev).rows(`select * from resolve_invitees(array[]::uuid[], array[$1]::uuid[])`, [u.dev2]));
    await denied(() => as(db, u.finClerk).rows(`select * from resolve_invitees(array[]::uuid[], array[$1]::uuid[])`, [u.dev2]));
  });

  it("heads invite their whole team and individuals elsewhere, but not another whole department", async () => {
    const th = as(db, u.techHead);
    const team = await th.rows<{ user_id: string }>(`select * from resolve_invitees(array[$1]::uuid[], array[$2]::uuid[])`, [d.tech, u.mktMember]);
    expect(new Set(team.map((r) => r.user_id))).toEqual(new Set([u.dev, u.dev2, u.mktMember])); // not themself
    await denied(() => th.rows(`select * from resolve_invitees(array[$1]::uuid[], array[]::uuid[])`, [d.mkt]));
  });

  it("the Super Admin can invite any department; inactive people are left out", async () => {
    await asOwner(db, `update profiles set active = false where id = $1`, [u.dev2]);
    const all = await as(db, u.admin).rows<{ user_id: string }>(`select * from resolve_invitees(array[$1, $2]::uuid[], array[]::uuid[])`, [d.tech, d.mkt]);
    expect(all.map((r) => r.user_id).sort()).toEqual([u.techHead, u.dev, u.mktHead, u.mktMember].sort());
    await asOwner(db, `update profiles set active = true where id = $1`, [u.dev2]);
  });

  it("recording a meeting notifies invitees; only they, the organiser and the Super Admin see it", async () => {
    const th = as(db, u.techHead);
    const [{ record_meeting: mid }] = await th.rows<{ record_meeting: string }>(
      `select record_meeting('Sprint review', '', now() + interval '1 day', now() + interval '1 day 1 hour',
        array[$1]::uuid[], array[]::uuid[], 'evt1', 'https://meet.google.com/abc', null)`, [d.tech]);
    expect(await as(db, u.dev).rows(`select id from meetings`)).toHaveLength(1);
    expect(await as(db, u.dev).rows(`select * from notifications where kind = 'meeting_invite'`)).toHaveLength(1);
    expect(await as(db, u.mktMember).rows(`select id from meetings`)).toHaveLength(0);
    expect(await as(db, u.mktHead).rows(`select * from meeting_invitees`)).toHaveLength(0);
    expect(await as(db, u.admin).rows(`select id from meetings`)).toHaveLength(1);
    await denied(() => as(db, u.dev).rows(`select cancel_meeting($1)`, [mid]));
    await denied(() => as(db, u.dev).rows(`insert into meetings (organizer_id, title, starts_at, ends_at) values ($1, 'x', now(), now() + interval '1 hour')`, [u.dev]));
    await th.rows(`select cancel_meeting($1)`, [mid]);
    expect(await as(db, u.dev).rows(`select * from notifications where kind = 'meeting_cancelled'`)).toHaveLength(1);
  });

  it("a head cannot record a meeting for another whole department", async () => {
    await denied(() => as(db, u.techHead).rows(
      `select record_meeting('x', '', now() + interval '1 day', now() + interval '1 day 1 hour', array[$1]::uuid[], array[]::uuid[], null, null, null)`, [d.mkt]));
  });
});

describe("Google Calendar tokens", () => {
  it("signed-in users can never read or store tokens", async () => {
    await denied(() => as(db, u.techHead).rows(`select * from google_connections`));
    await denied(() => as(db, u.techHead).rows(`select google_refresh_token($1)`, [u.techHead]));
    await denied(() => as(db, u.techHead).rows(`select store_google_connection($1, 'a@snazzl.in', 'tok', '')`, [u.techHead]));
    await denied(() => as(db, u.admin).rows(`select snazzl_secret_key()`));
  });

  it("the server stores tokens encrypted and reads them back; only heads/admin can connect", async () => {
    await asService(db, `select store_google_connection($1, 'th@snazzl.in', 'refresh-123', 'calendar.events')`, [u.techHead]);
    const raw = await asOwner<{ enc: string }>(db, `select encode(refresh_token_enc, 'escape') as enc from google_connections`);
    expect(raw[0].enc).not.toContain("refresh-123");
    const tok = await asService<{ t: string }>(db, `select google_refresh_token($1) as t`, [u.techHead]);
    expect(tok[0].t).toBe("refresh-123");
    await denied(() => asService(db, `select store_google_connection($1, 'dev@snazzl.in', 'x', '')`, [u.dev]));
    const s = await as(db, u.techHead).rows<{ connected: boolean }>(`select * from google_connection_status()`);
    expect(s[0].connected).toBe(true);
    const s2 = await as(db, u.dev).rows<{ connected: boolean }>(`select * from google_connection_status()`);
    expect(s2[0].connected).toBe(false);
  });
});
