-- Snazzl Phase 1: identity, roles, departments, projects, tasks, notifications, audit.
-- Every permission rule lives here (RLS + triggers). The UI only mirrors them.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.app_role        as enum ('finance');
create type public.department_kind as enum ('standard', 'business_relations');
create type public.project_status  as enum ('active', 'on_hold', 'completed', 'archived');
create type public.task_status     as enum ('todo', 'in_progress', 'in_review', 'blocked', 'done');
create type public.task_priority   as enum ('low', 'medium', 'high', 'urgent');
create type public.task_effort     as enum ('S', 'M', 'L');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id                  smallint primary key default 1 check (id = 1),
  company_name        text not null default 'Snazzl',
  company_domain      text,                       -- e.g. 'snazzl.in'; sign-in restricted to it
  setup_completed_at  timestamptz,
  updated_at          timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

create table public.departments (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) > 0),
  slug           text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  uses_projects  boolean not null default false,  -- Technology: Department > Project > Task
  kind           public.department_kind not null default 'standard',
  created_at     timestamptz not null default now()
);
create unique index departments_name_key on public.departments (lower(name));

create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  email           text not null unique,
  full_name       text not null default '',
  avatar_url      text,
  is_super_admin  boolean not null default false,
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

create table public.department_members (
  user_id        uuid not null references public.profiles (id) on delete cascade,
  department_id  uuid not null references public.departments (id) on delete restrict,
  is_head        boolean not null default false,
  joined_at      timestamptz not null default now(),
  primary key (user_id, department_id)
);
create unique index department_members_one_head on public.department_members (department_id) where is_head;
create index department_members_dept_idx on public.department_members (department_id);

create table public.user_roles (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        public.app_role not null,
  granted_by  uuid references public.profiles (id),
  granted_at  timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.invitations (
  id                uuid primary key default gen_random_uuid(),
  email             text not null,
  full_name         text not null default '',
  department_id     uuid references public.departments (id) on delete set null,
  is_head           boolean not null default false,
  roles             public.app_role[] not null default '{}',
  make_super_admin  boolean not null default false,
  invited_by        uuid references public.profiles (id),
  created_at        timestamptz not null default now(),
  accepted_at       timestamptz
);
create unique index invitations_email_key on public.invitations (lower(email));

create table public.projects (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.departments (id) on delete restrict,
  name           text not null check (length(trim(name)) > 0),
  description    text not null default '',
  status         public.project_status not null default 'active',
  start_date     date,
  due_date       date,
  created_by     uuid references public.profiles (id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index projects_dept_idx on public.projects (department_id);

create table public.project_members (
  project_id  uuid not null references public.projects (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  added_at    timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id);

create table public.tasks (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.departments (id) on delete restrict,
  project_id     uuid references public.projects (id) on delete restrict,
  title          text not null check (length(trim(title)) > 0),
  description    text not null default '',
  assignee_id    uuid references public.profiles (id) on delete set null,
  priority       public.task_priority not null default 'medium',
  effort         public.task_effort not null default 'M',
  due_date       date,
  status         public.task_status not null default 'todo',
  progress       smallint not null default 0 check (progress between 0 and 100),
  added_by_self  boolean not null default false,
  created_by     uuid references public.profiles (id) default auth.uid(),
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index tasks_dept_idx     on public.tasks (department_id);
create index tasks_project_idx  on public.tasks (project_id);
create index tasks_assignee_idx on public.tasks (assignee_id);

create table public.task_notes (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) default auth.uid(),
  body        text not null check (length(trim(body)) > 0),
  created_at  timestamptz not null default now()
);
create index task_notes_task_idx on public.task_notes (task_id);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text not null default '',
  link        text,
  dedupe_key  text unique,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  table_name  text not null,
  row_id      text,
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Permission helpers (security definer: they read role tables without RLS recursion)
-- ---------------------------------------------------------------------------
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active);
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and is_super_admin);
$$;

create or replace function public.is_finance() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_roles r join profiles p on p.id = r.user_id
    where r.user_id = auth.uid() and r.role = 'finance' and p.active);
$$;

create or replace function public.is_head_of(dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from department_members m join profiles p on p.id = m.user_id
    where m.user_id = auth.uid() and m.department_id = dept and m.is_head and p.active);
$$;

create or replace function public.is_member_of(dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from department_members m join profiles p on p.id = m.user_id
    where m.user_id = auth.uid() and m.department_id = dept and p.active);
$$;

create or replace function public.user_in_department(uid uuid, dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from department_members where user_id = uid and department_id = dept);
$$;

create or replace function public.can_view_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects pr
    where pr.id = pid and (
      public.is_super_admin() or public.is_finance() or public.is_head_of(pr.department_id)
      or (public.is_active_user() and exists (
            select 1 from project_members pm where pm.project_id = pr.id and pm.user_id = auth.uid()))));
$$;

create or replace function public.is_project_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from project_members where project_id = pid and user_id = auth.uid());
$$;

-- True for server-side contexts (service role, migrations, seed scripts): no signed-in user.
-- Anonymous visitors have no table or function grants, so they can never reach a guard.
-- (current_user cannot be used: inside security definer functions it is the owner.)
create or replace function public.is_trusted_context() returns boolean
language sql stable as $$
  select auth.uid() is null;
$$;

-- ---------------------------------------------------------------------------
-- Internal helpers: notifications + audit
-- ---------------------------------------------------------------------------
create or replace function public.notify(
  p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into notifications (user_id, kind, title, body, link, dedupe_key)
  values (p_user, p_kind, p_title, coalesce(p_body, ''), p_link, p_dedupe)
  on conflict (dedupe_key) do nothing;
end $$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
begin
  if tg_op = 'DELETE' then
    rid := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'user_id');
  else
    rid := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'user_id');
  end if;
  insert into audit_log (actor_id, action, table_name, row_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, rid,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Auth: invite-only, company-domain sign-in
-- ---------------------------------------------------------------------------
-- Supabase "Before User Created" hook. Enable it in Dashboard > Authentication > Hooks.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_email  text := lower(coalesce(event -> 'user' ->> 'email', ''));
  v_domain text;
begin
  select lower(company_domain) into v_domain from app_settings where id = 1;
  if v_domain is not null and v_email not like ('%@' || v_domain) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'Please sign in with your company Google account.'));
  end if;
  if not exists (select 1 from invitations where lower(email) = v_email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'You have not been invited to Snazzl yet. Ask your admin for an invite.'));
  end if;
  return '{}'::jsonb;
end $$;

-- Create the profile and apply the invitation when the auth user is created.
create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv invitations%rowtype;
  r   public.app_role;
begin
  select * into inv from invitations where lower(email) = lower(new.email) limit 1;

  insert into profiles (id, email, full_name, avatar_url, is_super_admin)
  values (
    new.id, lower(new.email),
    coalesce(nullif(inv.full_name, ''), new.raw_user_meta_data ->> 'full_name',
             new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url',
    coalesce(inv.make_super_admin, false))
  on conflict (id) do nothing;

  if inv.id is not null then
    if inv.department_id is not null then
      if inv.is_head then
        update department_members set is_head = false where department_id = inv.department_id and is_head;
      end if;
      insert into department_members (user_id, department_id, is_head)
      values (new.id, inv.department_id, inv.is_head) on conflict do nothing;
    end if;
    foreach r in array inv.roles loop
      insert into user_roles (user_id, role, granted_by) values (new.id, r, inv.invited_by) on conflict do nothing;
    end loop;
    update invitations set accepted_at = now() where id = inv.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- Guards and business rules
-- ---------------------------------------------------------------------------
-- Only the Super Admin may change privilege fields on a profile; never leave zero super admins.
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted_context() and not public.is_super_admin() then
    if new.is_super_admin is distinct from old.is_super_admin
       or new.active is distinct from old.active
       or new.email is distinct from old.email then
      raise exception 'Only the Super Admin can change roles, status or email' using errcode = '42501';
    end if;
  end if;
  if (old.is_super_admin and old.active) and not (new.is_super_admin and new.active)
     and not exists (select 1 from profiles where is_super_admin and active and id <> old.id) then
    raise exception 'There must always be at least one active Super Admin';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- Department flags must stay consistent with existing data.
create or replace function public.departments_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.uses_projects and not old.uses_projects
     and exists (select 1 from tasks where department_id = new.id and project_id is null) then
    raise exception 'This department has tasks without a project. Move them into projects first.';
  end if;
  if not new.uses_projects and old.uses_projects
     and exists (select 1 from projects where department_id = new.id) then
    raise exception 'This department still has projects.';
  end if;
  return new;
end $$;
create trigger departments_guard before update on public.departments
  for each row execute function public.departments_guard();

create or replace function public.projects_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from departments where id = new.department_id and uses_projects) then
    raise exception 'Projects can only be created in a department that uses projects';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger projects_guard before insert or update on public.projects
  for each row execute function public.projects_guard();

-- Task rules: project required where the department uses projects; assignee must be in the
-- department; team members only add tasks for themselves and only edit progress/status.
create or replace function public.tasks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uses_projects boolean;
  v_privileged    boolean := public.is_trusted_context()
                             or public.is_super_admin()
                             or public.is_head_of(new.department_id);
begin
  select uses_projects into v_uses_projects from departments where id = new.department_id;

  if v_uses_projects then
    if new.project_id is null then
      raise exception 'Choose a project: every task in this department belongs to a project';
    end if;
    if not exists (select 1 from projects where id = new.project_id and department_id = new.department_id) then
      raise exception 'The project does not belong to this department';
    end if;
  elsif new.project_id is not null then
    raise exception 'This department does not use projects';
  end if;

  if new.assignee_id is not null and not public.user_in_department(new.assignee_id, new.department_id) then
    raise exception 'The assignee must be a member of the department';
  end if;

  if tg_op = 'INSERT' then
    if v_privileged then
      new.added_by_self := false;
    else
      -- Team member adding their own task.
      if new.assignee_id is distinct from auth.uid() then
        raise exception 'You can only add tasks for yourself' using errcode = '42501';
      end if;
      if new.project_id is not null and not public.is_project_member(new.project_id) then
        raise exception 'You can only add tasks to projects you work on' using errcode = '42501';
      end if;
      new.added_by_self := true;
      new.created_by := auth.uid();
    end if;
  else
    new.added_by_self := old.added_by_self;
    new.created_by := old.created_by;
    if not v_privileged and not (public.is_head_of(old.department_id)) then
      -- Assignee / self-creator: progress, status always; details only on own added tasks.
      if new.department_id is distinct from old.department_id
         or new.project_id is distinct from old.project_id
         or new.assignee_id is distinct from old.assignee_id then
        raise exception 'Only the department head can move or reassign a task' using errcode = '42501';
      end if;
      if not (old.added_by_self and old.created_by = auth.uid()) and (
           new.title is distinct from old.title
           or new.description is distinct from old.description
           or new.priority is distinct from old.priority
           or new.effort is distinct from old.effort
           or new.due_date is distinct from old.due_date) then
        raise exception 'You can update progress and status on assigned tasks; ask your head to change details'
          using errcode = '42501';
      end if;
    end if;
  end if;

  -- Status / progress consistency.
  if new.status = 'done' then
    new.progress := 100;
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger tasks_guard before insert or update on public.tasks
  for each row execute function public.tasks_guard();

-- After a task is written: keep project membership, notify assignee and head.
create or replace function public.tasks_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_head uuid;
  v_link text := '/tasks/' || new.id;
  v_who  text;
begin
  if new.project_id is not null and new.assignee_id is not null then
    insert into project_members (project_id, user_id) values (new.project_id, new.assignee_id)
    on conflict do nothing;
  end if;

  if new.assignee_id is not null and new.assignee_id is distinct from auth.uid()
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform public.notify(new.assignee_id, 'task_assigned', 'New task: ' || new.title,
      case when new.due_date is not null then 'Due ' || to_char(new.due_date, 'DD Mon YYYY') else '' end,
      v_link);
  end if;

  if new.status = 'blocked' and (tg_op = 'INSERT' or old.status is distinct from 'blocked') then
    select coalesce(nullif(full_name, ''), email) into v_who from profiles where id = new.assignee_id;
    select user_id into v_head from department_members where department_id = new.department_id and is_head;
    if v_head is not null and v_head is distinct from auth.uid() then
      perform public.notify(v_head, 'task_blocked', 'Blocked: ' || new.title,
        coalesce(v_who, 'Someone') || ' marked this task blocked', v_link);
    elsif v_head is null then
      perform public.notify(p.id, 'task_blocked', 'Blocked: ' || new.title,
        coalesce(v_who, 'Someone') || ' marked this task blocked', v_link)
      from profiles p where p.is_super_admin and p.active and p.id is distinct from auth.uid();
    end if;
  end if;
  return new;
end $$;
create trigger tasks_after_write after insert or update on public.tasks
  for each row execute function public.tasks_after_write();

-- Daily overdue reminders (scheduled with pg_cron where available, see below).
create or replace function public.notify_overdue_tasks() returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  n integer := 0;
  t record;
begin
  for t in
    select id, title, assignee_id, due_date from tasks
    where status <> 'done' and due_date < v_today and assignee_id is not null
  loop
    perform public.notify(t.assignee_id, 'task_overdue', 'Overdue: ' || t.title,
      'Was due ' || to_char(t.due_date, 'DD Mon YYYY'), '/tasks/' || t.id,
      'overdue:' || t.id || ':' || v_today);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create or replace function public.set_department_head(p_department uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can choose department heads' using errcode = '42501';
  end if;
  update department_members set is_head = false where department_id = p_department and is_head;
  if p_user is not null then
    insert into department_members (user_id, department_id, is_head) values (p_user, p_department, true)
    on conflict (user_id, department_id) do update set is_head = true;
  end if;
end $$;

create or replace function public.complete_setup() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can complete setup' using errcode = '42501';
  end if;
  update app_settings set setup_completed_at = coalesce(setup_completed_at, now()), updated_at = now() where id = 1;
end $$;

-- Project progress, weighted by effort (S=1, M=2, L=3). Only for projects the caller can view;
-- returns aggregates so members see the true progress without seeing teammates' tasks.
create or replace function public.project_progress(p_department uuid default null)
returns table (project_id uuid, progress numeric, task_count integer, done_count integer,
               open_count integer, overdue_count integer)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(round(sum(case t.effort when 'S' then 1 when 'M' then 2 else 3 end * t.progress)::numeric
                  / nullif(sum(case t.effort when 'S' then 1 when 'M' then 2 else 3 end), 0), 1), 0),
         count(t.id)::int,
         count(t.id) filter (where t.status = 'done')::int,
         count(t.id) filter (where t.status <> 'done')::int,
         count(t.id) filter (where t.status <> 'done'
                              and t.due_date < (now() at time zone 'Asia/Kolkata')::date)::int
  from projects p
  left join tasks t on t.project_id = p.id
  where (p_department is null or p.department_id = p_department)
    and public.can_view_project(p.id)
  group by p.id;
$$;

-- ---------------------------------------------------------------------------
-- Audit triggers (permission changes)
-- ---------------------------------------------------------------------------
create trigger audit_profiles after insert or update or delete on public.profiles
  for each row execute function public.audit_row();
create trigger audit_department_members after insert or update or delete on public.department_members
  for each row execute function public.audit_row();
create trigger audit_user_roles after insert or update or delete on public.user_roles
  for each row execute function public.audit_row();
create trigger audit_departments after insert or update or delete on public.departments
  for each row execute function public.audit_row();
create trigger audit_invitations after insert or update or delete on public.invitations
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.app_settings       enable row level security;
alter table public.departments        enable row level security;
alter table public.profiles           enable row level security;
alter table public.department_members enable row level security;
alter table public.user_roles         enable row level security;
alter table public.invitations        enable row level security;
alter table public.projects           enable row level security;
alter table public.project_members    enable row level security;
alter table public.tasks              enable row level security;
alter table public.task_notes         enable row level security;
alter table public.notifications      enable row level security;
alter table public.audit_log          enable row level security;

-- Anonymous visitors get nothing; signed-in users are limited by the policies below.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke execute on all functions in schema public from anon, public;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated;
revoke execute on function public.handle_new_auth_user() from authenticated;
revoke execute on function public.notify(uuid, text, text, text, text, text) from authenticated;
revoke execute on function public.notify_overdue_tasks() from authenticated;
revoke execute on function public.audit_row() from authenticated;

-- app_settings
create policy app_settings_read on public.app_settings for select to authenticated
  using (public.is_active_user());
create policy app_settings_write on public.app_settings for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- departments: everyone signed in sees the list; Super Admin manages.
create policy departments_read on public.departments for select to authenticated
  using (public.is_active_user());
create policy departments_insert on public.departments for insert to authenticated
  with check (public.is_super_admin());
create policy departments_update on public.departments for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy departments_delete on public.departments for delete to authenticated
  using (public.is_super_admin());

-- profiles: company directory readable by all active users; edit own name/avatar.
create policy profiles_read on public.profiles for select to authenticated
  using (public.is_active_user() or id = auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_super_admin())
  with check (id = auth.uid() or public.is_super_admin());

-- department_members: readable by all (assignee lists); Super Admin manages.
create policy members_read on public.department_members for select to authenticated
  using (public.is_active_user());
create policy members_insert on public.department_members for insert to authenticated
  with check (public.is_super_admin());
create policy members_update on public.department_members for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy members_delete on public.department_members for delete to authenticated
  using (public.is_super_admin());

-- user_roles: own roles, or Super Admin.
create policy roles_read on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_super_admin());
create policy roles_insert on public.user_roles for insert to authenticated
  with check (public.is_super_admin());
create policy roles_delete on public.user_roles for delete to authenticated
  using (public.is_super_admin());

-- invitations: Super Admin only.
create policy invitations_all on public.invitations for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- projects
create policy projects_read on public.projects for select to authenticated
  using (public.is_super_admin() or public.is_finance() or public.is_head_of(department_id)
         or (public.is_active_user() and public.is_project_member(id)));
create policy projects_insert on public.projects for insert to authenticated
  with check (public.is_super_admin() or public.is_head_of(department_id));
create policy projects_update on public.projects for update to authenticated
  using (public.is_super_admin() or public.is_head_of(department_id))
  with check (public.is_super_admin() or public.is_head_of(department_id));
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_super_admin() or public.is_head_of(department_id));

-- project_members
create policy project_members_read on public.project_members for select to authenticated
  using (user_id = auth.uid() or public.can_view_project(project_id));
create policy project_members_write on public.project_members for insert to authenticated
  with check (exists (select 1 from public.projects p where p.id = project_id
              and (public.is_super_admin() or public.is_head_of(p.department_id))));
create policy project_members_delete on public.project_members for delete to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id
         and (public.is_super_admin() or public.is_head_of(p.department_id))));

-- tasks
create policy tasks_read on public.tasks for select to authenticated
  using (public.is_super_admin() or public.is_head_of(department_id)
         or (public.is_active_user() and (assignee_id = auth.uid() or (added_by_self and created_by = auth.uid()))));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.is_super_admin() or public.is_head_of(department_id)
              or (public.is_member_of(department_id) and assignee_id = auth.uid()));
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_super_admin() or public.is_head_of(department_id)
         or (public.is_active_user() and (assignee_id = auth.uid() or (added_by_self and created_by = auth.uid()))))
  with check (public.is_super_admin() or public.is_head_of(department_id)
              or (public.is_active_user() and (assignee_id = auth.uid() or (added_by_self and created_by = auth.uid()))));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_super_admin() or public.is_head_of(department_id)
         or (public.is_active_user() and added_by_self and created_by = auth.uid()));

-- task_notes: visible with the task; anyone who can see the task can add a note as themselves.
create policy task_notes_read on public.task_notes for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id));
create policy task_notes_insert on public.task_notes for insert to authenticated
  with check (author_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id));
create policy task_notes_delete on public.task_notes for delete to authenticated
  using (author_id = auth.uid() or public.is_super_admin());

-- notifications: own only; may mark read or delete.
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = auth.uid());

-- audit_log: Super Admin reads; nobody writes directly.
create policy audit_read on public.audit_log for select to authenticated
  using (public.is_super_admin());

-- Column-level limits on top of RLS.
revoke insert, update, delete on public.notifications from authenticated;  -- written by triggers only
grant update (read_at) on public.notifications to authenticated;          -- may only mark read
grant delete on public.notifications to authenticated;
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url, is_super_admin, active) on public.profiles to authenticated;
revoke insert, delete on public.profiles from authenticated;             -- created by the auth trigger
revoke insert, update, delete on public.audit_log from authenticated;     -- append-only, from triggers

-- Auth hook runs as supabase_auth_admin (exists on Supabase; created by the test shim).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Scheduling (Supabase only; skipped where pg_cron is unavailable, e.g. unit tests)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 09:00 IST = 03:30 UTC
    perform cron.schedule('snazzl-overdue-tasks', '30 3 * * *', 'select public.notify_overdue_tasks()');
  end if;
end $$;
