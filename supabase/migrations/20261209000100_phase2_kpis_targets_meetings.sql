-- Snazzl Phase 2: KPIs (with written definitions), weekly targets, Google Calendar meetings.
-- Team Members never see KPIs or scores; only the Super Admin and heads (own department) do.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.kpi_period    as enum ('weekly', 'monthly', 'quarterly');
create type public.kpi_direction as enum ('higher_better', 'lower_better');
create type public.kpi_scope     as enum ('department', 'person');
create type public.kpi_source    as enum ('manual', 'tasks_completed', 'on_time_pct', 'effort_delivered');
create type public.target_source as enum ('manual', 'tasks_completed', 'effort_points');
create type public.meeting_status as enum ('scheduled', 'cancelled');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

/** Monday of the week containing d (weeks run Monday to Sunday). */
create or replace function public.week_start(d date) returns date
language sql immutable as $$ select d - (extract(isodow from d)::int - 1) $$;

create or replace function public.kpi_period_start(p public.kpi_period, d date) returns date
language sql immutable as $$
  select case p
    when 'weekly' then d - (extract(isodow from d)::int - 1)
    when 'monthly' then date_trunc('month', d)::date
    else date_trunc('quarter', d)::date end
$$;

create or replace function public.kpi_period_end(p public.kpi_period, start_date date) returns date
language sql immutable as $$
  select (start_date + case p when 'weekly' then interval '7 days'
                              when 'monthly' then interval '1 month'
                              else interval '3 months' end)::date
$$;

create or replace function public.effort_weight(e public.task_effort) returns integer
language sql immutable as $$ select case e when 'S' then 1 when 'M' then 2 else 3 end $$;

create or replace function public.is_head_of_any() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from department_members m join profiles p on p.id = m.user_id
                 where m.user_id = auth.uid() and m.is_head and p.active);
$$;

/** KPIs and scores: Super Admin, or head of that department. Never Team Members. */
create or replace function public.can_view_kpis(dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.is_head_of(dept);
$$;

-- ---------------------------------------------------------------------------
-- KPIs
-- ---------------------------------------------------------------------------
create table public.kpis (
  id                 uuid primary key default gen_random_uuid(),
  department_id      uuid not null references public.departments (id) on delete restrict,
  scope              public.kpi_scope not null default 'department',
  owner_id           uuid references public.profiles (id) on delete set null,
  name               text not null check (length(trim(name)) > 0),
  unit               text not null default '',
  period             public.kpi_period not null default 'monthly',
  target             numeric(14,2) not null,
  direction          public.kpi_direction not null default 'higher_better',
  source             public.kpi_source not null default 'manual',
  -- The written definition is mandatory and shown next to the KPI everywhere.
  what_is_counted    text not null check (length(trim(what_is_counted)) > 0),
  formula            text not null check (length(trim(formula)) > 0),
  period_definition  text not null check (length(trim(period_definition)) > 0),
  active             boolean not null default true,
  created_by         uuid references public.profiles (id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint kpis_person_needs_owner check (scope = 'department' or owner_id is not null)
);
create index kpis_dept_idx on public.kpis (department_id);

create table public.kpi_values (
  id            uuid primary key default gen_random_uuid(),
  kpi_id        uuid not null references public.kpis (id) on delete cascade,
  period_start  date not null,
  actual        numeric(14,2) not null,
  note          text not null default '',
  recorded_by   uuid references public.profiles (id) default auth.uid(),
  recorded_at   timestamptz not null default now(),
  unique (kpi_id, period_start)
);

create or replace function public.kpis_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is not null and not public.user_in_department(new.owner_id, new.department_id) then
    raise exception 'The KPI owner must be a member of the department';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger kpis_guard before insert or update on public.kpis
  for each row execute function public.kpis_guard();

create or replace function public.kpi_values_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare k kpis%rowtype;
begin
  select * into k from kpis where id = new.kpi_id;
  if k.source <> 'manual' then
    raise exception 'This KPI is calculated automatically from tasks; it cannot be entered by hand';
  end if;
  if new.period_start <> public.kpi_period_start(k.period, new.period_start) then
    raise exception 'The period must start on % boundaries', k.period;
  end if;
  new.recorded_at := now();
  new.recorded_by := coalesce(auth.uid(), new.recorded_by);
  return new;
end $$;
create trigger kpi_values_guard before insert or update on public.kpi_values
  for each row execute function public.kpi_values_guard();

/** Actual for one KPI and period: entered value, or calculated from tasks. */
create or replace function public.kpi_actual(k public.kpis, p_start date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  p_end date := public.kpi_period_end(k.period, p_start);
  v numeric;
begin
  if k.source = 'manual' then
    select actual into v from kpi_values where kpi_id = k.id and period_start = p_start;
    return v;
  end if;
  if k.source = 'tasks_completed' then
    select count(*) into v from tasks t
    where t.department_id = k.department_id and t.status = 'done'
      and (k.scope = 'department' or t.assignee_id = k.owner_id)
      and (t.completed_at at time zone 'Asia/Kolkata')::date >= p_start
      and (t.completed_at at time zone 'Asia/Kolkata')::date < p_end;
  elsif k.source = 'effort_delivered' then
    select coalesce(sum(public.effort_weight(t.effort)), 0) into v from tasks t
    where t.department_id = k.department_id and t.status = 'done'
      and (k.scope = 'department' or t.assignee_id = k.owner_id)
      and (t.completed_at at time zone 'Asia/Kolkata')::date >= p_start
      and (t.completed_at at time zone 'Asia/Kolkata')::date < p_end;
  else -- on_time_pct: share of tasks finished in the period that were done by their due date
    select round(100.0 * count(*) filter (where (t.completed_at at time zone 'Asia/Kolkata')::date <= t.due_date)
                 / nullif(count(*), 0), 1) into v
    from tasks t
    where t.department_id = k.department_id and t.status = 'done' and t.due_date is not null
      and (k.scope = 'department' or t.assignee_id = k.owner_id)
      and (t.completed_at at time zone 'Asia/Kolkata')::date >= p_start
      and (t.completed_at at time zone 'Asia/Kolkata')::date < p_end;
  end if;
  return v;
end $$;

/** The last p_periods periods (oldest first) for every KPI the caller may see. */
create or replace function public.kpi_series(p_department uuid default null, p_periods integer default 8)
returns table (kpi_id uuid, period_start date, actual numeric)
language sql stable security definer set search_path = public as $$
  select k.id, ps.start_date, public.kpi_actual(k, ps.start_date)
  from kpis k
  cross join lateral (
    select public.kpi_period_start(k.period, (public.today_ist() - case k.period
             when 'weekly' then make_interval(days => 7 * i)
             when 'monthly' then make_interval(months => i)
             else make_interval(months => 3 * i) end)::date) as start_date
    from generate_series(0, greatest(1, least(p_periods, 52)) - 1) as i
  ) ps
  where (p_department is null or k.department_id = p_department)
    and public.can_view_kpis(k.department_id)
  order by k.id, ps.start_date;
$$;

-- ---------------------------------------------------------------------------
-- Weekly targets
-- ---------------------------------------------------------------------------
create table public.target_metrics (
  id              uuid primary key default gen_random_uuid(),
  department_id   uuid not null references public.departments (id) on delete restrict,
  key             text not null check (key ~ '^[a-z0-9_]+$'),
  label           text not null check (length(trim(label)) > 0),
  description     text not null default '',
  source          public.target_source not null default 'manual',
  default_target  integer not null default 0 check (default_target >= 0),
  active          boolean not null default true,
  created_by      uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (department_id, key)
);

create table public.weekly_targets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  metric_id   uuid not null references public.target_metrics (id) on delete cascade,
  week_start  date not null check (extract(isodow from week_start) = 1),
  target      integer not null check (target >= 0),
  set_by      uuid references public.profiles (id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  unique (user_id, metric_id, week_start)
);

create table public.activity_logs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  metric_id    uuid not null references public.target_metrics (id) on delete cascade,
  occurred_on  date not null default public.today_ist(),
  quantity     integer not null default 1 check (quantity > 0 and quantity <= 1000),
  note         text not null default '',
  created_at   timestamptz not null default now()
);
create index activity_logs_user_idx on public.activity_logs (user_id, occurred_on);

create or replace function public.metric_department(p_metric uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from target_metrics where id = p_metric;
$$;

create or replace function public.weekly_targets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.user_in_department(new.user_id, public.metric_department(new.metric_id)) then
    raise exception 'Targets can only be set for members of the department';
  end if;
  new.updated_at := now();
  new.set_by := coalesce(auth.uid(), new.set_by);
  return new;
end $$;
create trigger weekly_targets_guard before insert or update on public.weekly_targets
  for each row execute function public.weekly_targets_guard();

create or replace function public.activity_logs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare m target_metrics%rowtype;
begin
  select * into m from target_metrics where id = new.metric_id;
  if m.source <> 'manual' then
    raise exception 'This target is counted automatically from tasks';
  end if;
  if not public.user_in_department(new.user_id, m.department_id) then
    raise exception 'You can only log activity for your own department';
  end if;
  if new.occurred_on > public.today_ist() then
    raise exception 'Activity cannot be logged in the future';
  end if;
  return new;
end $$;
create trigger activity_logs_guard before insert or update on public.activity_logs
  for each row execute function public.activity_logs_guard();

/**
 * Weekly progress per person and metric. Team members get only their own rows (target and
 * count; the app shows no score to them). The target falls back to the metric's default.
 */
create or replace function public.weekly_target_progress(p_week date, p_department uuid default null)
returns table (user_id uuid, metric_id uuid, department_id uuid, target integer, target_is_default boolean, actual numeric)
language sql stable security definer set search_path = public as $$
  with wk as (select public.week_start(p_week) as s, public.week_start(p_week) + 7 as e)
  select dm.user_id, m.id, m.department_id,
         coalesce(wt.target, m.default_target),
         wt.id is null,
         case m.source
           when 'manual' then (select coalesce(sum(a.quantity), 0) from activity_logs a, wk
                               where a.user_id = dm.user_id and a.metric_id = m.id
                                 and a.occurred_on >= wk.s and a.occurred_on < wk.e)
           when 'tasks_completed' then (select count(*) from tasks t, wk
                               where t.assignee_id = dm.user_id and t.department_id = m.department_id and t.status = 'done'
                                 and (t.completed_at at time zone 'Asia/Kolkata')::date >= wk.s
                                 and (t.completed_at at time zone 'Asia/Kolkata')::date < wk.e)
           else (select coalesce(sum(public.effort_weight(t.effort)), 0) from tasks t, wk
                 where t.assignee_id = dm.user_id and t.department_id = m.department_id and t.status = 'done'
                   and (t.completed_at at time zone 'Asia/Kolkata')::date >= wk.s
                   and (t.completed_at at time zone 'Asia/Kolkata')::date < wk.e)
         end::numeric
  from target_metrics m
  join department_members dm on dm.department_id = m.department_id
  join profiles p on p.id = dm.user_id and p.active
  cross join wk
  left join weekly_targets wt on wt.user_id = dm.user_id and wt.metric_id = m.id and wt.week_start = wk.s
  where m.active
    and (p_department is null or m.department_id = p_department)
    and (public.is_super_admin() or public.is_head_of(m.department_id) or dm.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Meetings and Google Calendar
-- ---------------------------------------------------------------------------
create table public.google_connections (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  google_email       text not null,
  refresh_token_enc  bytea not null,
  scopes             text not null default '',
  connected_at       timestamptz not null default now()
);

create table public.meetings (
  id               uuid primary key default gen_random_uuid(),
  organizer_id     uuid not null references public.profiles (id) on delete cascade,
  title            text not null check (length(trim(title)) > 0),
  description      text not null default '',
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  status           public.meeting_status not null default 'scheduled',
  google_event_id  text,
  meet_link        text,
  calendar_link    text,
  created_at       timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index meetings_starts_idx on public.meetings (starts_at);

create table public.meeting_invitees (
  meeting_id         uuid not null references public.meetings (id) on delete cascade,
  user_id            uuid not null references public.profiles (id) on delete cascade,
  email              text not null,
  via_department_id  uuid references public.departments (id) on delete set null,
  primary key (meeting_id, user_id)
);
create index meeting_invitees_user_idx on public.meeting_invitees (user_id);

create or replace function public.can_view_meeting(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active_user() and (
    public.is_super_admin()
    or exists (select 1 from meetings where id = mid and organizer_id = auth.uid())
    or exists (select 1 from meeting_invitees where meeting_id = mid and user_id = auth.uid()));
$$;

create or replace function public.can_schedule_meetings() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.is_head_of_any();
$$;

/**
 * Who a meeting would invite. Enforces the invite rules:
 * Super Admin: anyone. Department heads: their own whole department(s), plus individual
 * people from any department, but not another whole department. Team members: nobody.
 */
create or replace function public.resolve_invitees(p_departments uuid[], p_users uuid[])
returns table (user_id uuid, email text, full_name text, via_department_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare d uuid;
begin
  if not public.can_schedule_meetings() then
    raise exception 'Only the Super Admin and department heads can schedule meetings' using errcode = '42501';
  end if;
  foreach d in array coalesce(p_departments, '{}') loop
    if not (public.is_super_admin() or public.is_head_of(d)) then
      raise exception 'You can invite your own whole team and individual people from other departments, but not another whole department'
        using errcode = '42501';
    end if;
  end loop;
  return query
    select distinct on (p.id) p.id, p.email, p.full_name, x.via
    from (
      select m.user_id as uid, m.department_id as via, 0 as pref
      from department_members m where m.department_id = any (coalesce(p_departments, '{}'))
      union all
      select u, null::uuid, 1 from unnest(coalesce(p_users, '{}')) as u
    ) x
    join profiles p on p.id = x.uid and p.active
    where p.id is distinct from auth.uid()
    order by p.id, x.pref;
end $$;

/** Records a meeting after the Google Calendar event was created, and notifies invitees. */
create or replace function public.record_meeting(
  p_title text, p_description text, p_starts timestamptz, p_ends timestamptz,
  p_departments uuid[], p_users uuid[],
  p_google_event_id text, p_meet_link text, p_calendar_link text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  mid uuid;
  r record;
  n integer := 0;
begin
  insert into meetings (organizer_id, title, description, starts_at, ends_at, google_event_id, meet_link, calendar_link)
  values (auth.uid(), p_title, coalesce(p_description, ''), p_starts, p_ends, p_google_event_id, p_meet_link, p_calendar_link)
  returning id into mid;
  for r in select * from public.resolve_invitees(p_departments, p_users) loop
    insert into meeting_invitees (meeting_id, user_id, email, via_department_id)
    values (mid, r.user_id, r.email, r.via_department_id);
    perform public.notify(r.user_id, 'meeting_invite', 'Meeting: ' || p_title,
      to_char(p_starts at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM') || ' IST', '/meetings');
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'Choose at least one person to invite';
  end if;
  return mid;
end $$;

create or replace function public.cancel_meeting(p_meeting uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m meetings%rowtype;
begin
  select * into m from meetings where id = p_meeting;
  if m.id is null or not (m.organizer_id = auth.uid() or public.is_super_admin()) then
    raise exception 'Only the organiser can cancel this meeting' using errcode = '42501';
  end if;
  update meetings set status = 'cancelled' where id = p_meeting;
  perform public.notify(i.user_id, 'meeting_cancelled', 'Cancelled: ' || m.title,
    to_char(m.starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM') || ' IST', '/meetings')
  from meeting_invitees i where i.meeting_id = p_meeting;
end $$;

-- Google refresh tokens: encrypted with a key kept in Supabase Vault. Only the server
-- (service role) can store or read them; signed-in users only see whether they are connected.
create or replace function public.snazzl_secret_key() returns text
language plpgsql stable security definer set search_path = public as $$
declare k text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'snazzl_encryption_key' limit 1;
  if k is null then raise exception 'Encryption key snazzl_encryption_key is missing from Vault'; end if;
  return k;
end $$;

create or replace function public.store_google_connection(p_user uuid, p_email text, p_refresh_token text, p_scopes text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (
    select 1 from profiles p where p.id = p_user and p.active and (p.is_super_admin
      or exists (select 1 from department_members m where m.user_id = p.id and m.is_head))) then
    raise exception 'Only the Super Admin and department heads can connect a calendar';
  end if;
  insert into google_connections (user_id, google_email, refresh_token_enc, scopes, connected_at)
  values (p_user, lower(p_email), pgp_sym_encrypt(p_refresh_token, public.snazzl_secret_key()), coalesce(p_scopes, ''), now())
  on conflict (user_id) do update
    set google_email = excluded.google_email, refresh_token_enc = excluded.refresh_token_enc,
        scopes = excluded.scopes, connected_at = now();
end $$;

create or replace function public.google_refresh_token(p_user uuid) returns text
language sql stable security definer set search_path = public, extensions as $$
  select pgp_sym_decrypt(refresh_token_enc, public.snazzl_secret_key()) from google_connections where user_id = p_user;
$$;

create or replace function public.google_connection_status()
returns table (connected boolean, google_email text, connected_at timestamptz)
language sql stable security definer set search_path = public as $$
  select true, g.google_email, g.connected_at from google_connections g where g.user_id = auth.uid()
  union all
  select false, null, null where not exists (select 1 from google_connections where user_id = auth.uid())
  limit 1;
$$;

create or replace function public.disconnect_google() returns void
language sql security definer set search_path = public as $$
  delete from google_connections where user_id = auth.uid();
$$;

-- Create the encryption key inside the database (never in code), if Vault is available.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'vault')
     and not exists (select 1 from vault.secrets where name = 'snazzl_encryption_key') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'snazzl_encryption_key',
      'Snazzl: encrypts Google Calendar tokens and partner passwords');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.kpis               enable row level security;
alter table public.kpi_values         enable row level security;
alter table public.target_metrics     enable row level security;
alter table public.weekly_targets     enable row level security;
alter table public.activity_logs      enable row level security;
alter table public.google_connections enable row level security;
alter table public.meetings           enable row level security;
alter table public.meeting_invitees   enable row level security;

revoke all on public.kpis, public.kpi_values, public.target_metrics, public.weekly_targets,
  public.activity_logs, public.google_connections, public.meetings, public.meeting_invitees from anon;
grant select, insert, update, delete on public.kpis, public.kpi_values, public.target_metrics,
  public.weekly_targets, public.activity_logs to authenticated;
grant select on public.meetings, public.meeting_invitees to authenticated;
revoke all on public.google_connections from authenticated;   -- server only

-- KPIs: Super Admin, or head of the department. Nobody else.
create policy kpis_read on public.kpis for select to authenticated using (public.can_view_kpis(department_id));
create policy kpis_write on public.kpis for insert to authenticated with check (public.can_view_kpis(department_id));
create policy kpis_update on public.kpis for update to authenticated
  using (public.can_view_kpis(department_id)) with check (public.can_view_kpis(department_id));
create policy kpis_delete on public.kpis for delete to authenticated using (public.can_view_kpis(department_id));

create policy kpi_values_all on public.kpi_values for all to authenticated
  using (exists (select 1 from public.kpis k where k.id = kpi_id and public.can_view_kpis(k.department_id)))
  with check (exists (select 1 from public.kpis k where k.id = kpi_id and public.can_view_kpis(k.department_id)));

-- Target metrics: readable by the department's members (they need the labels), managed by the head.
create policy target_metrics_read on public.target_metrics for select to authenticated
  using (public.can_view_kpis(department_id) or public.is_member_of(department_id));
create policy target_metrics_write on public.target_metrics for insert to authenticated
  with check (public.can_view_kpis(department_id));
create policy target_metrics_update on public.target_metrics for update to authenticated
  using (public.can_view_kpis(department_id)) with check (public.can_view_kpis(department_id));
create policy target_metrics_delete on public.target_metrics for delete to authenticated
  using (public.can_view_kpis(department_id));

-- Weekly targets: the head sets them; each person can read their own.
create policy weekly_targets_read on public.weekly_targets for select to authenticated
  using ((public.is_active_user() and user_id = auth.uid()) or public.can_view_kpis(public.metric_department(metric_id)));
create policy weekly_targets_insert on public.weekly_targets for insert to authenticated
  with check (public.can_view_kpis(public.metric_department(metric_id)));
create policy weekly_targets_update on public.weekly_targets for update to authenticated
  using (public.can_view_kpis(public.metric_department(metric_id)))
  with check (public.can_view_kpis(public.metric_department(metric_id)));
create policy weekly_targets_delete on public.weekly_targets for delete to authenticated
  using (public.can_view_kpis(public.metric_department(metric_id)));

-- Activity: people log their own; the head can see (and correct) the department's.
create policy activity_read on public.activity_logs for select to authenticated
  using ((public.is_active_user() and user_id = auth.uid()) or public.can_view_kpis(public.metric_department(metric_id)));
create policy activity_insert on public.activity_logs for insert to authenticated
  with check (public.is_active_user() and user_id = auth.uid());
create policy activity_delete on public.activity_logs for delete to authenticated
  using ((public.is_active_user() and user_id = auth.uid()) or public.can_view_kpis(public.metric_department(metric_id)));
revoke update on public.activity_logs from authenticated;

-- Meetings: organiser, invitees and the Super Admin can see them. Written only through RPCs.
create policy meetings_read on public.meetings for select to authenticated using (public.can_view_meeting(id));
create policy meeting_invitees_read on public.meeting_invitees for select to authenticated
  using (public.can_view_meeting(meeting_id));

-- Function access
revoke execute on function
  public.today_ist(), public.week_start(date), public.kpi_period_start(public.kpi_period, date),
  public.kpi_period_end(public.kpi_period, date), public.effort_weight(public.task_effort),
  public.is_head_of_any(), public.can_view_kpis(uuid), public.kpi_actual(public.kpis, date),
  public.kpi_series(uuid, integer), public.metric_department(uuid),
  public.weekly_target_progress(date, uuid), public.can_view_meeting(uuid), public.can_schedule_meetings(),
  public.resolve_invitees(uuid[], uuid[]),
  public.record_meeting(text, text, timestamptz, timestamptz, uuid[], uuid[], text, text, text),
  public.cancel_meeting(uuid), public.snazzl_secret_key(),
  public.store_google_connection(uuid, text, text, text), public.google_refresh_token(uuid),
  public.google_connection_status(), public.disconnect_google()
from public, anon;

grant execute on function
  public.today_ist(), public.week_start(date), public.kpi_period_start(public.kpi_period, date),
  public.kpi_period_end(public.kpi_period, date), public.effort_weight(public.task_effort),
  public.is_head_of_any(), public.can_view_kpis(uuid), public.kpi_series(uuid, integer),
  public.metric_department(uuid), public.weekly_target_progress(date, uuid), public.can_view_meeting(uuid),
  public.can_schedule_meetings(), public.resolve_invitees(uuid[], uuid[]),
  public.record_meeting(text, text, timestamptz, timestamptz, uuid[], uuid[], text, text, text),
  public.cancel_meeting(uuid), public.google_connection_status(), public.disconnect_google()
to authenticated;

-- Encryption and token access: server (service role) only.
revoke execute on function public.snazzl_secret_key(), public.store_google_connection(uuid, text, text, text),
  public.google_refresh_token(uuid), public.kpi_actual(public.kpis, date) from authenticated;
grant execute on function public.store_google_connection(uuid, text, text, text), public.google_refresh_token(uuid)
  to service_role;
