-- Onboarded brands: the signed MOU document.
--   * One file per onboarded brand (PDF, Word or a photo, up to 20 MB), kept in a private
--     Storage bucket under <brand id>/. Uploading again replaces it.
--   * Who can see, upload or replace it: the same people who see the onboarded brand (its
--     owner, the Business Relations head and Super Admins).
--   * The database records who uploaded it and when.

alter table public.onboarded_brands
  add column mou_path        text,
  add column mou_name        text not null default '' check (length(mou_name) <= 200),
  add column mou_uploaded_by uuid references public.profiles (id) on delete set null,
  add column mou_uploaded_at timestamptz,
  add constraint onboarded_mou_in_brand_folder check (mou_path is null or mou_path like brand_id::text || '/%');

create or replace function public.onboarded_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.catalogue_status = 'done' and old.catalogue_status <> 'done' and auth.uid() is not null then
    insert into brand_events (brand_id, user_id, kind, occurred_on) values (new.brand_id, auth.uid(), 'catalogue_done', public.today_ist());
  end if;
  if tg_op = 'UPDATE' then new.brand_id := old.brand_id; end if;
  -- Who uploaded the MOU and when: set here, never by the caller.
  if tg_op = 'INSERT' or new.mou_path is distinct from old.mou_path then
    if new.mou_path is null then
      new.mou_name := ''; new.mou_uploaded_by := null; new.mou_uploaded_at := null;
    else
      new.mou_uploaded_by := auth.uid(); new.mou_uploaded_at := now();
    end if;
  elsif not public.is_trusted_context() then
    new.mou_name := old.mou_name; new.mou_uploaded_by := old.mou_uploaded_by; new.mou_uploaded_at := old.mou_uploaded_at;
  end if;
  return new;
end $$;

-- Private bucket; path <brand id>/<file>. Skipped where Storage is absent (unit tests).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('mou', 'mou', false, 20971520, array[
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
    on conflict (id) do nothing;

    execute $p$create policy mou_read on storage.objects for select to authenticated
      using (bucket_id = 'mou' and public.can_view_brand(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy mou_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'mou' and public.can_view_brand(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy mou_delete on storage.objects for delete to authenticated
      using (bucket_id = 'mou' and public.can_view_brand(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;
