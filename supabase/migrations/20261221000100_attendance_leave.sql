-- Attendance, leave and work from home.
--   * Everyone applies for leave or work from home (WFH) for themselves. Leave types: personal
--     day off, health, bereavement, other (other needs a description). No allowances or limits.
--   * Only Super Admins approve or reject (never their own request), see everyone's requests,
--     mark attendance and manage holidays and the weekly off day(s). A Super Admin can also
--     record leave for someone (approved at once).
--   * People see their own requests and their own attendance only. Heads see nothing extra.
--   * Requests are never deleted: they are cancelled (pending ones by their owner; approved
--     ones by their owner before they start, or by a Super Admin at any time).
--   * New requests notify every Super Admin; decisions notify the person (with push).

create type public.request_kind as enum ('leave', 'wfh');
create type public.leave_type as enum ('personal', 'health', 'bereavement', 'other');
create type public.request_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.day_part as enum ('full', 'first_half', 'second_half');
create type public.attendance_status as enum ('present', 'wfh', 'half_day', 'leave', 'absent');

-- Weekly off days, as day-of-week numbers (0 = Sunday ... 6 = Saturday). Default: Sunday.
alter table public.app_settings add column week_off smallint[] not null default '{0}'
  check (week_off <@ '{0,1,2,3,4,5,6}'::smallint[]);

-- ---------------------------------------------------------------------------
-- Holidays
-- ---------------------------------------------------------------------------
create table public.holidays (
  day         date primary key,
  name        text not null check (btrim(name) <> '' and length(name) <= 100),
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.holidays enable row level security;

create policy holidays_read on public.holidays for select to authenticated
  using (public.is_active_user());
create policy holidays_insert on public.holidays for insert to authenticated
  with check (public.is_super_admin());
create policy holidays_update on public.holidays for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy holidays_delete on public.holidays for delete to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- Leave and WFH requests
-- ---------------------------------------------------------------------------
create table public.leave_requests (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  kind           public.request_kind not null,
  leave_type     public.leave_type,
  day_part       public.day_part not null default 'full',
  start_date     date not null,
  end_date       date not null,
  reason         text not null default '' check (length(reason) <= 1000),
  status         public.request_status not null default 'pending',
  decided_by     uuid references public.profiles (id) on delete set null,
  decided_at     timestamptz,
  decision_note  text not null default '' check (length(decision_note) <= 500),
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint leave_dates_order check (end_date >= start_date),
  constraint leave_dates_span check (end_date - start_date <= 92),
  constraint leave_type_only_for_leave check ((kind = 'leave') = (leave_type is not null)),
  constraint leave_other_needs_reason check (leave_type is distinct from 'other' or btrim(reason) <> ''),
  constraint leave_half_day_single check (day_part = 'full' or start_date = end_date),
  constraint leave_reject_needs_note check (status <> 'rejected' or btrim(decision_note) <> '')
);
create index leave_requests_user_idx on public.leave_requests (user_id, start_date desc);
create index leave_requests_open_idx on public.leave_requests (start_date, end_date)
  where status in ('pending', 'approved');
alter table public.leave_requests enable row level security;

create policy leave_read on public.leave_requests for select to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.is_super_admin());
create policy leave_insert on public.leave_requests for insert to authenticated
  with check (public.is_active_user() and (user_id = auth.uid() or public.is_super_admin()));
create policy leave_update on public.leave_requests for update to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.is_super_admin())
  with check ((user_id = auth.uid() and public.is_active_user()) or public.is_super_admin());
-- No delete policy: requests are cancelled, never removed.

create or replace function public.leave_requests_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  trusted boolean := public.is_trusted_context();
  admin   boolean := public.is_super_admin();
begin
  new.updated_at := now();

  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if not trusted then
      if new.user_id is distinct from auth.uid() and not admin then
        raise exception 'You can only apply for yourself' using errcode = '42501';
      end if;
      if not exists (select 1 from profiles where id = new.user_id and active) then
        raise exception 'That person is not active';
      end if;
      if new.start_date < public.today_ist() - 60 then
        raise exception 'The start date is more than 60 days ago';
      end if;
      if new.start_date > public.today_ist() + 365 then
        raise exception 'The start date is more than a year away';
      end if;
      new.decided_by := null; new.decided_at := null; new.decision_note := '';
      if admin and new.user_id <> auth.uid() then
        -- A Super Admin recording leave for someone: approved at once.
        new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
      else
        new.status := 'pending';
      end if;
    end if;
  else
    if not trusted then
      if (new.user_id, new.kind, new.leave_type, new.day_part, new.start_date, new.end_date, new.reason, new.created_by, new.created_at)
         is distinct from (old.user_id, old.kind, old.leave_type, old.day_part, old.start_date, old.end_date, old.reason, old.created_by, old.created_at) then
        raise exception 'A request can''t be changed; cancel it and apply again' using errcode = '42501';
      end if;
      if new.status = old.status then
        raise exception 'This request is already %', old.status;
      end if;
      if old.status = 'pending' and new.status in ('approved', 'rejected') then
        if not admin then
          raise exception 'Only a Super Admin can approve or reject requests' using errcode = '42501';
        end if;
        if old.user_id = auth.uid() then
          raise exception 'Nobody approves their own request; another Super Admin decides' using errcode = '42501';
        end if;
        new.decided_by := auth.uid(); new.decided_at := now();
      elsif old.status = 'pending' and new.status = 'cancelled' then
        new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.decision_note := old.decision_note;
      elsif old.status = 'approved' and new.status = 'cancelled' then
        if not admin and old.start_date <= public.today_ist() then
          raise exception 'This leave has already started; ask a Super Admin to cancel it' using errcode = '42501';
        end if;
        new.decided_by := old.decided_by; new.decided_at := old.decided_at;
      else
        raise exception 'A request can''t go from % to %', old.status, new.status;
      end if;
    end if;
  end if;

  -- No two open requests for the same day (two different halves of one day are fine).
  if new.status in ('pending', 'approved') and exists (
       select 1 from leave_requests r
       where r.user_id = new.user_id and r.id <> new.id and r.status in ('pending', 'approved')
         and r.start_date <= new.end_date and r.end_date >= new.start_date
         and not (r.day_part <> 'full' and new.day_part <> 'full' and r.day_part <> new.day_part)) then
    raise exception 'There is already a leave or WFH request for some of these days';
  end if;
  return new;
end $$;

create trigger leave_requests_guard before insert or update on public.leave_requests
  for each row execute function public.leave_requests_guard();

create or replace function public.leave_requests_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who   text;
  noun  text;   -- "leave" or "work from home"
  ask   text;   -- "asked for leave (Health)" / "asked to work from home"
  dates text;
  a     record;
begin
  select coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1)) into who from profiles where id = new.user_id;
  noun := case when new.kind = 'wfh' then 'work from home' else 'leave' end;
  ask := case when new.kind = 'wfh' then 'asked to work from home'
              else 'asked for leave (' || case new.leave_type when 'personal' then 'Personal day off' when 'health' then 'Health'
                                                              when 'bereavement' then 'Bereavement' else 'Other' end || ')' end;
  dates := to_char(new.start_date, 'DD/MM/YYYY')
        || case when new.end_date > new.start_date then ' to ' || to_char(new.end_date, 'DD/MM/YYYY') else '' end
        || case new.day_part when 'first_half' then ' (first half)' when 'second_half' then ' (second half)' else '' end;

  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      for a in select id from profiles where is_super_admin and active and id <> new.user_id loop
        perform public.notify(a.id, 'leave_requested', who || ' ' || ask, dates, '/attendance/requests');
      end loop;
    elsif new.status = 'approved' and new.created_by is distinct from new.user_id then
      perform public.notify(new.user_id, 'leave_decided', 'A Super Admin recorded ' || noun || ' for you', dates, '/leave');
    end if;
  elsif new.status is distinct from old.status then
    if new.status in ('approved', 'rejected') then
      perform public.notify(new.user_id, 'leave_decided',
        'Your ' || noun || ' request was ' || new.status::text,
        dates || case when btrim(new.decision_note) <> '' then ' · ' || new.decision_note else '' end, '/leave');
    elsif new.status = 'cancelled' then
      if auth.uid() is not distinct from new.user_id then
        -- The person withdrew it: tell the Super Admins.
        for a in select id from profiles where is_super_admin and active and id <> new.user_id loop
          perform public.notify(a.id, 'leave_cancelled', who || ' cancelled their ' || noun || ' request', dates, '/attendance/requests');
        end loop;
      elsif auth.uid() is not null then
        perform public.notify(new.user_id, 'leave_decided', 'Your ' || noun || ' was cancelled by a Super Admin', dates, '/leave');
      end if;
    end if;
  end if;
  return null;
end $$;

create trigger leave_requests_notify after insert or update on public.leave_requests
  for each row execute function public.leave_requests_notify();

-- ---------------------------------------------------------------------------
-- Attendance: one mark per person per day, by a Super Admin.
-- ---------------------------------------------------------------------------
create table public.attendance (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  status     public.attendance_status not null,
  note       text not null default '' check (length(note) <= 300),
  marked_by  uuid references public.profiles (id) on delete set null,
  marked_at  timestamptz not null default now(),
  primary key (user_id, day)
);
create index attendance_day_idx on public.attendance (day);
alter table public.attendance enable row level security;

create policy attendance_read on public.attendance for select to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.is_super_admin());
create policy attendance_insert on public.attendance for insert to authenticated
  with check (public.is_super_admin());
create policy attendance_update on public.attendance for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy attendance_delete on public.attendance for delete to authenticated
  using (public.is_super_admin());

create or replace function public.attendance_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted_context() then
    if new.day > public.today_ist() then
      raise exception 'Attendance can''t be marked for a future day';
    end if;
    new.marked_by := auth.uid();
  end if;
  new.marked_at := now();
  return new;
end $$;

create trigger attendance_guard before insert or update on public.attendance
  for each row execute function public.attendance_guard();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on public.holidays, public.leave_requests, public.attendance from anon;
grant select, insert, update, delete on public.holidays, public.attendance to authenticated;
grant select, insert, update on public.leave_requests to authenticated;
revoke delete on public.leave_requests from authenticated;
grant all on public.holidays, public.leave_requests, public.attendance to service_role;
revoke execute on function public.leave_requests_guard() from authenticated, anon;
revoke execute on function public.leave_requests_notify() from authenticated, anon;
revoke execute on function public.attendance_guard() from authenticated, anon;
