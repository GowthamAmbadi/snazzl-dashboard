-- Snazzl Phase 4: Business Relations workspace.
--
-- Who sees what:
--   Super Admin and the BR head ("BR managers"): every brand list, brand and credential row.
--   BR team members: only the brand lists they belong to. A shared brand is ONE record, so
--     partners on the same list see each other's updates.
--   Partner passwords: ONLY the Super Admin and the BR head, one at a time through an RPC that
--     logs every view; stored encrypted (Vault key) and never readable from a table.
--   Operations (catalogue team): a queue of partners and one action, "catalogue updated";
--     no access to credentials.
-- Stage changes need a remark and are recorded in an append-only history (never overwritten).

-- ---------------------------------------------------------------------------
-- Types and flags
-- ---------------------------------------------------------------------------
create type public.brand_stage as enum (
  'not_set', 'follow_up_required', 're_approach_required', 'documents_to_be_signed',
  'onboarded', 'catalogue_uploaded', 'denied_partnership');
create type public.brand_category   as enum ('men', 'women', 'kids', 'mixed', 'other');
create type public.catalogue_status as enum ('pending', 'half_done', 'done');
create type public.partner_status   as enum ('details_needed', 'ready_to_onboard', 'onboarded');

-- The department that updates catalogues (Operations). Editable later in department settings.
alter table public.departments add column catalogue_team boolean not null default false;
update public.departments set catalogue_team = true where lower(name) = 'operations';

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.br_department() returns uuid
language sql stable security definer set search_path = public as $$
  select id from departments where kind = 'business_relations' order by created_at limit 1;
$$;

create or replace function public.is_br_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or coalesce(public.is_head_of(public.br_department()), false);
$$;

create or replace function public.is_catalogue_team() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from department_members m join departments d on d.id = m.department_id join profiles p on p.id = m.user_id
    where m.user_id = auth.uid() and d.catalogue_team and p.active);
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.brand_lists (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  created_at  timestamptz not null default now()
);
create unique index brand_lists_name_key on public.brand_lists (lower(name));

create table public.brand_list_members (
  list_id  uuid not null references public.brand_lists (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (list_id, user_id)
);
create index brand_list_members_user_idx on public.brand_list_members (user_id);

create table public.brands (
  id              uuid primary key default gen_random_uuid(),
  list_id         uuid not null references public.brand_lists (id) on delete restrict,
  name            text not null check (length(trim(name)) > 0),
  stage           public.brand_stage not null default 'not_set',
  remarks         text not null default '',
  lead_name       text not null default '',
  lead_role       text not null default '',
  phone           text not null default '',
  lead_status     text not null default '',   -- result of the last call
  last_contacted  date,
  next_follow_up  date,
  poc             text not null default '',   -- Snazzl point of contact (name, as in the sheet)
  location        text not null default '',
  sheet           text not null default '',   -- source sheet in the original Excel file
  created_by      uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index brands_name_key on public.brands (lower(trim(name)));   -- one record per brand
create index brands_list_idx on public.brands (list_id);
create index brands_follow_up_idx on public.brands (next_follow_up);

create table public.brand_stage_history (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references public.brands (id) on delete cascade,
  changed_by  uuid references public.profiles (id) on delete set null,
  changed_at  timestamptz not null default now(),
  old_stage   public.brand_stage,
  new_stage   public.brand_stage not null,
  remark      text not null check (length(trim(remark)) > 0)
);
create index brand_stage_history_brand_idx on public.brand_stage_history (brand_id, changed_at);

create table public.onboarded_brands (
  id                uuid primary key default gen_random_uuid(),
  brand_id          uuid not null unique references public.brands (id) on delete cascade,
  category          public.brand_category,
  contact           text not null default '',
  area              text not null default '',
  map_link          text not null default '',
  onboarded_on      date not null default public.today_ist(),
  agreement         text not null default '',
  commission_pct    numeric(5,2) check (commission_pct is null or (commission_pct >= 0 and commission_pct <= 100)),
  catalogue_status  public.catalogue_status not null default 'pending',
  updated_at        timestamptz not null default now()
);

create table public.partner_credentials (
  id            uuid primary key default gen_random_uuid(),
  brand_id      uuid not null unique references public.brands (id) on delete cascade,
  contact_name  text not null default '',
  email         text not null default '',
  phone         text not null default '',
  map_link      text not null default '',
  status        public.partner_status not null default 'details_needed',
  has_password  boolean not null default false,
  updated_at    timestamptz not null default now()
);

create table public.partner_credential_secrets (
  credential_id  uuid primary key references public.partner_credentials (id) on delete cascade,
  password_enc   bytea not null,
  updated_by     uuid references public.profiles (id) on delete set null,
  updated_at     timestamptz not null default now()
);

create table public.credential_access_log (
  id             bigint generated always as identity primary key,
  credential_id  uuid references public.partner_credentials (id) on delete set null,
  brand_name     text not null,
  user_id        uuid references public.profiles (id) on delete set null,
  action         text not null check (action in ('view', 'set', 'import')),
  at             timestamptz not null default now()
);

-- Activity that counts towards BR weekly targets (written by triggers only).
create table public.brand_events (
  id           uuid primary key default gen_random_uuid(),
  brand_id     uuid not null references public.brands (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('contacted', 'followup', 'onboarded', 'catalogue_done')),
  occurred_on  date not null,
  created_at   timestamptz not null default now()
);
create index brand_events_user_idx on public.brand_events (user_id, occurred_on);

-- ---------------------------------------------------------------------------
-- Visibility helpers (need the tables)
-- ---------------------------------------------------------------------------
create or replace function public.is_list_member(lid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active_user() and exists (select 1 from brand_list_members where list_id = lid and user_id = auth.uid());
$$;

create or replace function public.can_view_brand(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_br_manager()
      or exists (select 1 from brands b where b.id = bid and public.is_list_member(b.list_id));
$$;

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------
create or replace function public.brand_list_members_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.user_in_department(new.user_id, public.br_department()) then
    raise exception 'Only Business Relations team members can be on a brand list';
  end if;
  return new;
end $$;
create trigger brand_list_members_guard before insert or update on public.brand_list_members
  for each row execute function public.brand_list_members_guard();

create or replace function public.brands_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if public.is_trusted_context() then return new; end if;
  if tg_op = 'INSERT' then
    new.stage := 'not_set';            -- stages change only through change_brand_stage (with a remark)
    new.created_by := auth.uid();
    return new;
  end if;
  if new.stage is distinct from old.stage and coalesce(current_setting('snazzl.stage_change', true), '') <> 'on' then
    raise exception 'Change the stage with a remark (stage changes are recorded in the history)' using errcode = '42501';
  end if;
  if new.list_id is distinct from old.list_id and not public.is_br_manager() then
    raise exception 'Only the BR head can move a brand to another list' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger brands_guard before insert or update on public.brands
  for each row execute function public.brands_guard();

-- Contacts and follow-ups count towards the person's weekly targets.
create or replace function public.brands_after_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.last_contacted is not null
     and new.last_contacted is distinct from old.last_contacted then
    insert into brand_events (brand_id, user_id, kind, occurred_on) values (new.id, auth.uid(), 'contacted', new.last_contacted);
    if old.stage in ('follow_up_required', 're_approach_required') then
      insert into brand_events (brand_id, user_id, kind, occurred_on) values (new.id, auth.uid(), 'followup', new.last_contacted);
    end if;
  end if;
  return new;
end $$;
create trigger brands_after_update after update on public.brands
  for each row execute function public.brands_after_update();

-- History is append-only: never updated; deleted only by the server with its brand (test cleanup).
create or replace function public.history_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' or not public.is_trusted_context() then
    raise exception 'Stage history cannot be changed or deleted' using errcode = '42501';
  end if;
  return old;
end $$;
create trigger history_guard before update or delete on public.brand_stage_history
  for each row execute function public.history_guard();

create or replace function public.onboarded_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.catalogue_status = 'done' and old.catalogue_status <> 'done' and auth.uid() is not null then
    insert into brand_events (brand_id, user_id, kind, occurred_on) values (new.brand_id, auth.uid(), 'catalogue_done', public.today_ist());
  end if;
  if tg_op = 'UPDATE' then new.brand_id := old.brand_id; end if;
  return new;
end $$;
create trigger onboarded_guard before insert or update on public.onboarded_brands
  for each row execute function public.onboarded_guard();

create or replace function public.credentials_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.brand_id := old.brand_id;
    -- The password and catalogue RPCs set this flag for their own update; direct edits can't.
    if not public.is_trusted_context() and coalesce(current_setting('snazzl.credential_rpc', true), '') <> 'on' then
      new.has_password := old.has_password;       -- only the password RPCs change this
      if new.status is distinct from old.status and not public.is_br_manager() then
        raise exception 'Only the BR head changes partner status (Operations uses "catalogue updated")' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger credentials_guard before insert or update on public.partner_credentials
  for each row execute function public.credentials_guard();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
/** The only way to change a brand's stage. Requires a remark; records history; moving to
    Onboarded creates the onboarded-brand and partner-credential records. */
create or replace function public.change_brand_stage(p_brand uuid, p_stage public.brand_stage, p_remark text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  b brands%rowtype;
begin
  if not public.can_view_brand(p_brand) then
    raise exception 'Brand not found' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_remark, ''))) = 0 then
    raise exception 'Write a remark to change the stage';
  end if;
  select * into b from brands where id = p_brand for update;
  if b.stage = p_stage then
    raise exception 'The brand is already at that stage';
  end if;

  perform set_config('snazzl.stage_change', 'on', true);
  update brands set stage = p_stage, remarks = trim(p_remark) where id = p_brand;
  perform set_config('snazzl.stage_change', 'off', true);

  insert into brand_stage_history (brand_id, changed_by, old_stage, new_stage, remark)
  values (p_brand, auth.uid(), b.stage, p_stage, trim(p_remark));

  if p_stage in ('onboarded', 'catalogue_uploaded') then
    insert into onboarded_brands (brand_id, contact, area) values (p_brand, b.lead_name, b.location)
    on conflict (brand_id) do nothing;
    insert into partner_credentials (brand_id, contact_name, phone) values (p_brand, b.lead_name, b.phone)
    on conflict (brand_id) do nothing;
    if p_stage = 'onboarded' and b.stage not in ('onboarded', 'catalogue_uploaded') then
      insert into brand_events (brand_id, user_id, kind, occurred_on) values (p_brand, auth.uid(), 'onboarded', public.today_ist());
    end if;
    if p_stage = 'catalogue_uploaded' then
      update onboarded_brands set catalogue_status = 'done' where brand_id = p_brand and catalogue_status <> 'done';
    end if;
  end if;
end $$;

/** Reveal one partner password. Super Admin and BR head only; every view is logged. */
create or replace function public.reveal_partner_password(p_credential uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v text; v_brand text;
begin
  if not public.is_br_manager() then
    raise exception 'Only the Super Admin and the Business Relations head can see passwords' using errcode = '42501';
  end if;
  select pgp_sym_decrypt(s.password_enc, public.snazzl_secret_key()), b.name into v, v_brand
  from partner_credential_secrets s join partner_credentials c on c.id = s.credential_id join brands b on b.id = c.brand_id
  where s.credential_id = p_credential;
  if v is null then raise exception 'No password saved for this partner'; end if;
  insert into credential_access_log (credential_id, brand_name, user_id, action) values (p_credential, v_brand, auth.uid(), 'view');
  return v;
end $$;

create or replace function public.set_partner_password(p_credential uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_brand text;
begin
  if not (public.is_br_manager() or public.is_trusted_context()) then
    raise exception 'Only the Super Admin and the Business Relations head can change passwords' using errcode = '42501';
  end if;
  if length(coalesce(p_password, '')) = 0 then raise exception 'Enter the password'; end if;
  select b.name into v_brand from partner_credentials c join brands b on b.id = c.brand_id where c.id = p_credential;
  if v_brand is null then raise exception 'Partner not found'; end if;
  insert into partner_credential_secrets (credential_id, password_enc, updated_by, updated_at)
  values (p_credential, pgp_sym_encrypt(p_password, public.snazzl_secret_key()), auth.uid(), now())
  on conflict (credential_id) do update set password_enc = excluded.password_enc, updated_by = excluded.updated_by, updated_at = now();
  perform set_config('snazzl.credential_rpc', 'on', true);
  update partner_credentials set has_password = true where id = p_credential;
  perform set_config('snazzl.credential_rpc', 'off', true);
  insert into credential_access_log (credential_id, brand_name, user_id, action)
  values (p_credential, v_brand, auth.uid(), case when public.is_trusted_context() then 'import' else 'set' end);
end $$;

/** Operations' queue: partners and their catalogue status, without any credential fields. */
create or replace function public.catalogue_queue()
returns table (credential_id uuid, brand_name text, contact text, area text, status public.partner_status, catalogue_status public.catalogue_status, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, b.name, o.contact, o.area, c.status, o.catalogue_status, c.updated_at
  from partner_credentials c
  join brands b on b.id = c.brand_id
  left join onboarded_brands o on o.brand_id = c.brand_id
  where public.is_catalogue_team() or public.is_br_manager()
  order by c.status, b.name;
$$;

/** Operations: the catalogue has been updated, so the partner is ready to onboard. */
create or replace function public.mark_catalogue_updated(p_credential uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_catalogue_team() or public.is_br_manager()) then
    raise exception 'Only Operations can mark a catalogue updated' using errcode = '42501';
  end if;
  perform set_config('snazzl.credential_rpc', 'on', true);
  update partner_credentials set status = 'ready_to_onboard' where id = p_credential and status = 'details_needed';
  if not found then raise exception 'This partner is not waiting for a catalogue update'; end if;
  perform set_config('snazzl.credential_rpc', 'off', true);
end $$;

-- Weekly targets: BR sources count brand activity. Replaces the Phase 2 version.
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
           when 'effort_points' then (select coalesce(sum(public.effort_weight(t.effort)), 0) from tasks t, wk
                 where t.assignee_id = dm.user_id and t.department_id = m.department_id and t.status = 'done'
                   and (t.completed_at at time zone 'Asia/Kolkata')::date >= wk.s
                   and (t.completed_at at time zone 'Asia/Kolkata')::date < wk.e)
           else (select count(*) from brand_events ev, wk
                 where ev.user_id = dm.user_id and ev.occurred_on >= wk.s and ev.occurred_on < wk.e
                   and ev.kind = case m.source when 'br_contacted' then 'contacted' when 'br_followups' then 'followup'
                                               when 'br_onboarded' then 'onboarded' else 'catalogue_done' end)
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

-- BR weekly targets with the starting values from the brief (editable on the targets page).
insert into public.target_metrics (department_id, key, label, description, source, default_target)
select d.id, x.key, x.label, x.description, x.source::public.target_source, x.default_target
from public.departments d
cross join (values
  ('brands_contacted', 'Brands contacted', 'Brands whose "last contacted" date you set this week', 'br_contacted', 20),
  ('follow_ups_done', 'Follow-ups done', 'Contacts on brands that needed a follow-up or re-approach', 'br_followups', 15),
  ('brands_onboarded', 'Brands onboarded', 'Brands you moved to Onboarded this week', 'br_onboarded', 2),
  ('catalogues_completed', 'Catalogues completed', 'Catalogues you marked Done this week', 'br_catalogues', 3)
) as x(key, label, description, source, default_target)
where d.kind = 'business_relations'
on conflict (department_id, key) do nothing;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.brand_lists                enable row level security;
alter table public.brand_list_members         enable row level security;
alter table public.brands                     enable row level security;
alter table public.brand_stage_history        enable row level security;
alter table public.onboarded_brands           enable row level security;
alter table public.partner_credentials        enable row level security;
alter table public.partner_credential_secrets enable row level security;
alter table public.credential_access_log      enable row level security;
alter table public.brand_events               enable row level security;

revoke all on public.brand_lists, public.brand_list_members, public.brands, public.brand_stage_history,
  public.onboarded_brands, public.partner_credentials, public.partner_credential_secrets,
  public.credential_access_log, public.brand_events from anon, authenticated;
grant select, insert, update, delete on public.brand_lists, public.brand_list_members, public.brands to authenticated;
grant select on public.brand_stage_history, public.credential_access_log, public.brand_events to authenticated;
grant select, update, delete on public.onboarded_brands, public.partner_credentials to authenticated;
-- partner_credential_secrets: no access at all for signed-in users (server and RPCs only).

create policy lists_read on public.brand_lists for select to authenticated
  using (public.is_br_manager() or public.is_list_member(id));
create policy lists_write on public.brand_lists for insert to authenticated with check (public.is_br_manager());
create policy lists_update on public.brand_lists for update to authenticated using (public.is_br_manager()) with check (public.is_br_manager());
create policy lists_delete on public.brand_lists for delete to authenticated using (public.is_br_manager());

create policy list_members_read on public.brand_list_members for select to authenticated
  using (public.is_br_manager() or public.is_list_member(list_id));
create policy list_members_write on public.brand_list_members for insert to authenticated with check (public.is_br_manager());
create policy list_members_delete on public.brand_list_members for delete to authenticated using (public.is_br_manager());

create policy brands_read on public.brands for select to authenticated
  using (public.is_br_manager() or public.is_list_member(list_id));
create policy brands_insert on public.brands for insert to authenticated
  with check (public.is_br_manager() or public.is_list_member(list_id));
create policy brands_update on public.brands for update to authenticated
  using (public.is_br_manager() or public.is_list_member(list_id))
  with check (public.is_br_manager() or public.is_list_member(list_id));
create policy brands_delete on public.brands for delete to authenticated using (public.is_super_admin());

create policy history_read on public.brand_stage_history for select to authenticated using (public.can_view_brand(brand_id));

create policy onboarded_read on public.onboarded_brands for select to authenticated using (public.can_view_brand(brand_id));
create policy onboarded_update on public.onboarded_brands for update to authenticated
  using (public.can_view_brand(brand_id)) with check (public.can_view_brand(brand_id));
create policy onboarded_delete on public.onboarded_brands for delete to authenticated using (public.is_super_admin());

create policy credentials_read on public.partner_credentials for select to authenticated using (public.can_view_brand(brand_id));
create policy credentials_update on public.partner_credentials for update to authenticated
  using (public.can_view_brand(brand_id)) with check (public.can_view_brand(brand_id));
create policy credentials_delete on public.partner_credentials for delete to authenticated using (public.is_super_admin());

create policy access_log_read on public.credential_access_log for select to authenticated using (public.is_br_manager());

create policy brand_events_read on public.brand_events for select to authenticated
  using ((public.is_active_user() and user_id = auth.uid()) or public.is_br_manager());

-- Function access
revoke execute on function
  public.br_department(), public.is_br_manager(), public.is_catalogue_team(), public.is_list_member(uuid),
  public.can_view_brand(uuid), public.change_brand_stage(uuid, public.brand_stage, text),
  public.reveal_partner_password(uuid), public.set_partner_password(uuid, text),
  public.catalogue_queue(), public.mark_catalogue_updated(uuid)
from public, anon;
grant execute on function
  public.br_department(), public.is_br_manager(), public.is_catalogue_team(), public.is_list_member(uuid),
  public.can_view_brand(uuid), public.change_brand_stage(uuid, public.brand_stage, text),
  public.reveal_partner_password(uuid), public.set_partner_password(uuid, text),
  public.catalogue_queue(), public.mark_catalogue_updated(uuid)
to authenticated;
grant execute on function public.set_partner_password(uuid, text) to service_role;
