-- Personal profiles: photo, name, job title, work phone, bio, date of birth.
-- Directory fields live on profiles (readable by everyone in the company). Date of birth is
-- private: only the person, the Super Admin and the head of their department can read it.

alter table public.profiles
  add column job_title            text not null default '',
  add column work_phone           text not null default '',
  add column bio                  text not null default '',
  add column profile_completed_at timestamptz;

alter table public.profiles
  add constraint profiles_job_title_len  check (char_length(job_title) <= 80),
  add constraint profiles_full_name_len  check (char_length(full_name) <= 120),
  add constraint profiles_bio_len        check (char_length(bio) <= 300),
  add constraint profiles_work_phone_fmt check (work_phone ~ '^[0-9+() -]{0,20}$'),
  -- Photos come from Google sign-in or from our own upload route; nothing else (no tracking links).
  add constraint profiles_avatar_source  check (
    avatar_url is null
    or avatar_url ~ '^https://lh3\.googleusercontent\.com/'
    or avatar_url ~ '^/api/avatar/[0-9a-f-]{36}(\?v=[0-9]+)?$');

-- People may edit their own new profile fields (column grants, like full_name and avatar_url).
grant update (job_title, work_phone, bio, profile_completed_at) on public.profiles to authenticated;

-- Is the signed-in user the head of a department this person belongs to?
create or replace function public.heads_user(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from department_members m
    where m.user_id = target and public.is_head_of(m.department_id));
$$;

create table public.profile_private (
  user_id        uuid primary key references public.profiles (id) on delete cascade,
  date_of_birth  date not null check (date_of_birth >= date '1940-01-01'),
  updated_at     timestamptz not null default now()
);
alter table public.profile_private enable row level security;

create policy private_read on public.profile_private for select to authenticated
  using (user_id = auth.uid() or public.is_super_admin() or public.heads_user(user_id));
create policy private_insert on public.profile_private for insert to authenticated
  with check (user_id = auth.uid() or public.is_super_admin());
create policy private_update on public.profile_private for update to authenticated
  using (user_id = auth.uid() or public.is_super_admin())
  with check (user_id = auth.uid() or public.is_super_admin());
create policy private_delete on public.profile_private for delete to authenticated
  using (public.is_super_admin());

-- Nobody can be born in the future or be younger than 14 (checked at write time, not in a
-- CHECK constraint, because "today" changes).
create or replace function public.profile_private_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.date_of_birth > (public.today_ist() - interval '14 years')::date then
    raise exception 'Date of birth looks wrong' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger profile_private_guard before insert or update on public.profile_private
  for each row execute function public.profile_private_guard();

revoke all on public.profile_private from anon;
grant select, insert, update, delete on public.profile_private to authenticated;
grant all on public.profile_private to service_role;
revoke execute on function public.heads_user(uuid) from public, anon;
grant execute on function public.heads_user(uuid) to authenticated, service_role;

-- Profile photos in private Storage. Path: <user id>/avatar. Every active user may view
-- them (they appear across the app); only the person (or the Super Admin) may change them.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy avatars_read on storage.objects for select to authenticated
      using (bucket_id = 'avatars' and public.is_active_user())$p$;
    execute $p$create policy avatars_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_super_admin()))$p$;
    execute $p$create policy avatars_update on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_super_admin()))
      with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_super_admin()))$p$;
    execute $p$create policy avatars_delete on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_super_admin()))$p$;
  end if;
end $$;
