-- Partner records (Partner access) no longer depend on brands.
--   * Each partner record keeps its own brand name.
--   * Deleting a brand keeps its partner record (and its encrypted password and access log);
--     the record is simply unlinked (brand_id becomes null).
--   * When a brand with the same name is onboarded again, it links to the existing unlinked
--     partner record instead of creating a duplicate.

alter table public.partner_credentials add column brand_name text not null default '';
update public.partner_credentials c set brand_name = b.name from public.brands b where b.id = c.brand_id;

alter table public.partner_credentials drop constraint partner_credentials_brand_id_fkey;
alter table public.partner_credentials alter column brand_id drop not null;
alter table public.partner_credentials
  add constraint partner_credentials_brand_id_fkey foreign key (brand_id) references public.brands (id) on delete set null;

create or replace function public.credentials_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_existing uuid;
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if coalesce(trim(new.brand_name), '') = '' and new.brand_id is not null then
      select name into new.brand_name from brands where id = new.brand_id;
    end if;
    -- Re-onboarding a brand whose partner record was kept: link that record instead.
    if new.brand_id is not null then
      select id into v_existing from partner_credentials
      where brand_id is null and lower(trim(brand_name)) = lower(trim(new.brand_name)) limit 1;
      if v_existing is not null then
        update partner_credentials set brand_id = new.brand_id where id = v_existing;
        return null;
      end if;
    end if;
    return new;
  end if;
  -- UPDATE: a record can be linked (null -> brand) or unlinked when its brand is deleted
  -- (brand -> null), but never moved to a different brand.
  if old.brand_id is not null and new.brand_id is not null and new.brand_id <> old.brand_id then
    new.brand_id := old.brand_id;
  end if;
  if not public.is_trusted_context() and coalesce(current_setting('snazzl.credential_rpc', true), '') <> 'on' then
    new.has_password := old.has_password;       -- only the password RPCs change this
    if new.status is distinct from old.status and not public.can_manage_partner_access() then
      raise exception 'Only the Technology head changes partner status' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Password functions use the stored brand name (the brand may no longer exist).
create or replace function public.reveal_partner_password(p_credential uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v text; v_brand text;
begin
  if not public.can_manage_partner_access() then
    raise exception 'Only the Technology head and Super Admins can see passwords' using errcode = '42501';
  end if;
  select pgp_sym_decrypt(s.password_enc, public.snazzl_secret_key()), c.brand_name into v, v_brand
  from partner_credential_secrets s join partner_credentials c on c.id = s.credential_id
  where s.credential_id = p_credential;
  if v is null then raise exception 'No password saved for this partner'; end if;
  insert into credential_access_log (credential_id, brand_name, user_id, action) values (p_credential, v_brand, auth.uid(), 'view');
  return v;
end $$;

create or replace function public.set_partner_password(p_credential uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_brand text;
begin
  if not (public.can_manage_partner_access() or public.is_trusted_context()) then
    raise exception 'Only the Technology head and Super Admins can change passwords' using errcode = '42501';
  end if;
  if length(coalesce(p_password, '')) = 0 then raise exception 'Enter the password'; end if;
  select brand_name into v_brand from partner_credentials where id = p_credential;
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
