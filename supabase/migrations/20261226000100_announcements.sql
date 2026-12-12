-- Announcements: a company notice board.
--   * Super Admins post to everyone or to any departments; heads post to departments they head.
--   * Everyone in the audience gets a notification (and a phone push).
--   * Optional: acknowledgement required ("I've read this"), pin, hide after a date, one
--     attachment (3 MB, private storage). Reactions: 👍 🎉 ❤️.
--   * The author and Super Admins see who has seen / acknowledged and can send a reminder
--     (at most once an hour per post).

create table public.announcements (
  id               uuid primary key default gen_random_uuid(),
  author_id        uuid references public.profiles (id) on delete set null,
  title            text not null check (btrim(title) <> '' and length(title) <= 150),
  body             text not null default '' check (length(body) <= 5000),
  audience_all     boolean not null default false,
  pinned           boolean not null default false,
  requires_ack     boolean not null default false,
  expires_on       date,
  attachment_path  text,
  attachment_name  text not null default '' check (length(attachment_name) <= 200),
  attachment_type  text not null default '' check (length(attachment_type) <= 120),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  edited_at        timestamptz,
  constraint announcement_attachment_folder check (attachment_path is null or attachment_path like id::text || '/%')
);
create index announcements_created_idx on public.announcements (created_at desc);

create table public.announcement_departments (
  announcement_id  uuid not null references public.announcements (id) on delete cascade,
  department_id    uuid not null references public.departments (id) on delete cascade,
  primary key (announcement_id, department_id)
);
create index announcement_departments_dept_idx on public.announcement_departments (department_id);

create table public.announcement_reads (
  announcement_id  uuid not null references public.announcements (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  seen_at          timestamptz not null default now(),
  acknowledged_at  timestamptz,
  primary key (announcement_id, user_id)
);
create index announcement_reads_user_idx on public.announcement_reads (user_id);

create table public.announcement_reactions (
  announcement_id  uuid not null references public.announcements (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  emoji            text not null check (emoji in ('👍', '🎉', '❤️')),
  created_at       timestamptz not null default now(),
  primary key (announcement_id, user_id, emoji)
);

alter table public.announcements            enable row level security;
alter table public.announcement_departments enable row level security;
alter table public.announcement_reads       enable row level security;
alter table public.announcement_reactions   enable row level security;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.can_see_announcement(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active_user() and exists (
    select 1 from announcements a
    where a.id = aid and (
      a.audience_all or a.author_id = auth.uid() or public.is_super_admin()
      or exists (select 1 from announcement_departments ad join department_members m on m.department_id = ad.department_id
                 where ad.announcement_id = a.id and m.user_id = auth.uid())));
$$;

create or replace function public.can_manage_announcement(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active_user() and exists (
    select 1 from announcements a where a.id = aid and (a.author_id = auth.uid() or public.is_super_admin()));
$$;

/** Active people the announcement is for (internal; managers use announcement_audience). */
create or replace function public.announcement_audience_ids(aid uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from profiles p join announcements a on a.id = aid
  where p.active and (a.audience_all or exists (
    select 1 from announcement_departments ad join department_members m on m.department_id = ad.department_id
    where ad.announcement_id = aid and m.user_id = p.id));
$$;

/** For the author and Super Admins: everyone in the audience with when they saw / acknowledged it. */
create or replace function public.announcement_audience(aid uuid)
returns table (user_id uuid, seen_at timestamptz, acknowledged_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_announcement(aid) then
    raise exception 'Only the author and Super Admins can see this' using errcode = '42501';
  end if;
  return query
    select ids.id, r.seen_at, r.acknowledged_at
    from public.announcement_audience_ids(aid) ids(id)
    left join announcement_reads r on r.announcement_id = aid and r.user_id = ids.id;
end $$;

/** Unexpired announcements the caller can see and hasn't opened yet (the sidebar badge). */
create or replace function public.unread_announcements() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from announcements a
  where (a.expires_on is null or a.expires_on >= public.today_ist())
    and coalesce(a.author_id, '00000000-0000-0000-0000-000000000000'::uuid) <> auth.uid()
    and public.can_see_announcement(a.id)
    and not exists (select 1 from announcement_reads r where r.announcement_id = a.id and r.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Posting, editing, reminding (the only ways to write announcements)
-- ---------------------------------------------------------------------------
create or replace function public.post_announcement(
  p_title text, p_body text, p_audience_all boolean, p_departments uuid[],
  p_requires_ack boolean, p_expires_on date, p_pinned boolean)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id    uuid;
  v_who   text;
  v_admin boolean := public.is_super_admin();
  d       uuid;
  u       uuid;
begin
  if not public.is_active_user() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'Give the announcement a title'; end if;
  if p_expires_on is not null and p_expires_on < public.today_ist() then
    raise exception 'The hide-after date is in the past';
  end if;
  if coalesce(p_audience_all, false) then
    if not v_admin then raise exception 'Only Super Admins can post to everyone' using errcode = '42501'; end if;
  else
    if coalesce(array_length(p_departments, 1), 0) = 0 then raise exception 'Choose who it is for'; end if;
    foreach d in array p_departments loop
      if not (v_admin or public.is_head_of(d)) then
        raise exception 'You can only post to departments you head' using errcode = '42501';
      end if;
    end loop;
  end if;

  insert into announcements (author_id, title, body, audience_all, pinned, requires_ack, expires_on)
  values (auth.uid(), trim(p_title), coalesce(p_body, ''), coalesce(p_audience_all, false), coalesce(p_pinned, false),
          coalesce(p_requires_ack, false), p_expires_on)
  returning id into v_id;
  if not coalesce(p_audience_all, false) then
    insert into announcement_departments (announcement_id, department_id)
    select v_id, x from (select distinct unnest(p_departments) as x) s;
  end if;
  -- The author has, of course, seen it.
  insert into announcement_reads (announcement_id, user_id, acknowledged_at) values (v_id, auth.uid(), now());

  select coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1)) into v_who from profiles where id = auth.uid();
  for u in select * from public.announcement_audience_ids(v_id) loop
    if u <> auth.uid() then
      perform public.notify(u, 'announcement', '📢 ' || trim(p_title),
        case when coalesce(p_requires_ack, false) then 'From ' || v_who || ' · please confirm you''ve read it' else 'From ' || v_who end,
        '/announcements#a-' || v_id);
    end if;
  end loop;
  return v_id;
end $$;

create or replace function public.update_announcement(
  p_id uuid, p_title text, p_body text, p_requires_ack boolean, p_expires_on date, p_pinned boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_announcement(p_id) then
    raise exception 'Only the author and Super Admins can edit this' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'Give the announcement a title'; end if;
  update announcements
  set title = trim(p_title), body = coalesce(p_body, ''), requires_ack = coalesce(p_requires_ack, false),
      expires_on = p_expires_on, pinned = coalesce(p_pinned, false), updated_at = now(),
      edited_at = case when (title, body) is distinct from (trim(p_title), coalesce(p_body, '')) then now() else edited_at end
  where id = p_id;
end $$;

create or replace function public.pin_announcement(p_id uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_announcement(p_id) then
    raise exception 'Only the author and Super Admins can pin this' using errcode = '42501';
  end if;
  update announcements set pinned = coalesce(p_pinned, false), updated_at = now() where id = p_id;
end $$;

/** Records (or clears) the attachment after the server uploads it. */
create or replace function public.set_announcement_attachment(p_id uuid, p_path text, p_name text, p_type text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_announcement(p_id) then
    raise exception 'Only the author and Super Admins can change this' using errcode = '42501';
  end if;
  update announcements
  set attachment_path = p_path, attachment_name = case when p_path is null then '' else coalesce(left(p_name, 200), '') end,
      attachment_type = case when p_path is null then '' else coalesce(left(p_type, 120), '') end, updated_at = now()
  where id = p_id;
end $$;

/** Nudge people who haven't seen it (or, for acknowledgement posts, confirmed it). Once an hour. */
create or replace function public.remind_announcement(p_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  a     announcements%rowtype;
  n     integer := 0;
  u     uuid;
  v_key text;
begin
  if not public.can_manage_announcement(p_id) then
    raise exception 'Only the author and Super Admins can send reminders' using errcode = '42501';
  end if;
  select * into a from announcements where id = p_id;
  v_key := 'ann-remind-' || p_id || '-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDDHH24');
  if exists (select 1 from notifications where dedupe_key like v_key || '-%') then
    raise exception 'A reminder was already sent this hour';
  end if;
  for u in
    select ids.id from public.announcement_audience_ids(p_id) ids(id)
    left join announcement_reads r on r.announcement_id = p_id and r.user_id = ids.id
    where ids.id <> auth.uid() and (r.user_id is null or (a.requires_ack and r.acknowledged_at is null))
  loop
    perform public.notify(u, 'announcement', '🔔 Reminder: ' || a.title,
      case when a.requires_ack then 'Please open it and confirm you''ve read it' else 'You haven''t opened this announcement yet' end,
      '/announcements#a-' || p_id, v_key || '-' || u);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Reads: your own only; times are set here, never backdated.
-- ---------------------------------------------------------------------------
create or replace function public.announcement_reads_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_trusted_context() then return new; end if;
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.seen_at := now();
    new.acknowledged_at := case when new.acknowledged_at is not null then now() end;
  else
    new.user_id := old.user_id; new.announcement_id := old.announcement_id;
    new.seen_at := old.seen_at;
    new.acknowledged_at := case when old.acknowledged_at is not null then old.acknowledged_at
                                when new.acknowledged_at is not null then now() end;
  end if;
  return new;
end $$;
create trigger announcement_reads_guard before insert or update on public.announcement_reads
  for each row execute function public.announcement_reads_guard();

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
create policy announcements_read on public.announcements for select to authenticated
  using (public.can_see_announcement(id));
create policy announcements_delete on public.announcements for delete to authenticated
  using (public.can_manage_announcement(id));

create policy announcement_departments_read on public.announcement_departments for select to authenticated
  using (public.can_see_announcement(announcement_id));

create policy announcement_reads_read on public.announcement_reads for select to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.can_manage_announcement(announcement_id));
create policy announcement_reads_insert on public.announcement_reads for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_announcement(announcement_id));
create policy announcement_reads_update on public.announcement_reads for update to authenticated
  using (user_id = auth.uid() and public.can_see_announcement(announcement_id))
  with check (user_id = auth.uid());

create policy announcement_reactions_read on public.announcement_reactions for select to authenticated
  using (public.can_see_announcement(announcement_id));
create policy announcement_reactions_insert on public.announcement_reactions for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_announcement(announcement_id));
create policy announcement_reactions_delete on public.announcement_reactions for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.announcements, public.announcement_departments, public.announcement_reads, public.announcement_reactions from anon;
revoke insert, update, delete on public.announcements, public.announcement_departments from authenticated;
grant select on public.announcements, public.announcement_departments to authenticated;
grant delete on public.announcements to authenticated;
grant select, insert, update on public.announcement_reads to authenticated;
revoke delete on public.announcement_reads from authenticated;
grant select, insert, delete on public.announcement_reactions to authenticated;
revoke update on public.announcement_reactions from authenticated;
grant all on public.announcements, public.announcement_departments, public.announcement_reads, public.announcement_reactions to service_role;

revoke execute on function
  public.announcement_audience_ids(uuid), public.announcement_reads_guard()
from public, anon, authenticated;
revoke execute on function
  public.can_see_announcement(uuid), public.can_manage_announcement(uuid), public.announcement_audience(uuid),
  public.unread_announcements(), public.post_announcement(text, text, boolean, uuid[], boolean, date, boolean),
  public.update_announcement(uuid, text, text, boolean, date, boolean), public.pin_announcement(uuid, boolean),
  public.set_announcement_attachment(uuid, text, text, text), public.remind_announcement(uuid)
from public, anon;
grant execute on function
  public.can_see_announcement(uuid), public.can_manage_announcement(uuid), public.announcement_audience(uuid),
  public.unread_announcements(), public.post_announcement(text, text, boolean, uuid[], boolean, date, boolean),
  public.update_announcement(uuid, text, text, boolean, date, boolean), public.pin_announcement(uuid, boolean),
  public.set_announcement_attachment(uuid, text, text, text), public.remind_announcement(uuid)
to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Attachments: private bucket, 3 MB. Path <announcement id>/<file>.
-- Skipped where Storage is absent (unit tests).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('announcements', 'announcements', false, 3145728, array[
      'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'application/pdf',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
    on conflict (id) do nothing;

    execute $p$create policy announcements_file_read on storage.objects for select to authenticated
      using (bucket_id = 'announcements' and public.can_see_announcement(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy announcements_file_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'announcements' and public.can_manage_announcement(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy announcements_file_delete on storage.objects for delete to authenticated
      using (bucket_id = 'announcements' and public.can_manage_announcement(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;
