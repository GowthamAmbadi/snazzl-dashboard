-- Business Relations rework.
--   1. Each brand has one owner: a Business Relations team member. Under the hood a brand still
--      sits on a list; every owner gets a personal list (created on first use). Brands already
--      on shared lists stay visible to everyone on that list.
--   2. Partner access (partner logins and passwords) moves to Technology: only Technology
--      heads and Super Admins see partner details or reveal / set passwords. Business
--      Relations no longer sees them.
--   3. Catalogues: one row per onboarded brand with "Catalogue: Done / Not done" and
--      "App integration: Yes / No". Members (and the head) can add an onboarded brand
--      directly; it then appears in Brand acquisition, Onboarded brands and Catalogues.

-- ---------------------------------------------------------------------------
-- 1. Owners
-- ---------------------------------------------------------------------------
/** The owner's personal brand list (exactly that one member), created if missing. A BR member
    may only ask for their own; the BR head and Super Admins for any BR member. */
create or replace function public.brand_list_for_owner(p_user uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_list uuid; v_name text;
begin
  if not (public.is_br_manager() or (p_user = auth.uid() and public.is_active_user())) then
    raise exception 'You can only add brands for yourself' using errcode = '42501';
  end if;
  if not public.user_in_department(p_user, public.br_department()) then
    raise exception 'The owner must be in Business Relations';
  end if;
  select l.id into v_list from brand_lists l
  where exists (select 1 from brand_list_members m where m.list_id = l.id and m.user_id = p_user)
    and (select count(*) from brand_list_members m where m.list_id = l.id) = 1
  order by l.created_at limit 1;
  if v_list is null then
    select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) into v_name from profiles where id = p_user;
    -- Names are unique; add a short suffix if a list with this name already exists.
    if exists (select 1 from brand_lists where lower(name) = lower(v_name)) then
      v_name := v_name || ' (' || left(p_user::text, 4) || ')';
    end if;
    insert into brand_lists (name) values (v_name) returning id into v_list;
    insert into brand_list_members (list_id, user_id) values (v_list, p_user);
  end if;
  return v_list;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Partner access: Technology heads and Super Admins
-- ---------------------------------------------------------------------------
create or replace function public.is_tech_head() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from department_members m join departments d on d.id = m.department_id join profiles p on p.id = m.user_id
    where m.user_id = auth.uid() and m.is_head and d.uses_projects and p.active);
$$;

create or replace function public.can_manage_partner_access() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.is_tech_head();
$$;

drop policy if exists credentials_read on public.partner_credentials;
drop policy if exists credentials_update on public.partner_credentials;
create policy credentials_read on public.partner_credentials for select to authenticated using (public.can_manage_partner_access());
create policy credentials_update on public.partner_credentials for update to authenticated
  using (public.can_manage_partner_access()) with check (public.can_manage_partner_access());

drop policy if exists access_log_read on public.credential_access_log;
create policy access_log_read on public.credential_access_log for select to authenticated using (public.can_manage_partner_access());

create or replace function public.credentials_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.brand_id := old.brand_id;
    if not public.is_trusted_context() and coalesce(current_setting('snazzl.credential_rpc', true), '') <> 'on' then
      new.has_password := old.has_password;       -- only the password RPCs change this
      if new.status is distinct from old.status and not public.can_manage_partner_access() then
        raise exception 'Only the Technology head changes partner status' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.reveal_partner_password(p_credential uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v text; v_brand text;
begin
  if not public.can_manage_partner_access() then
    raise exception 'Only the Technology head and Super Admins can see passwords' using errcode = '42501';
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
  if not (public.can_manage_partner_access() or public.is_trusted_context()) then
    raise exception 'Only the Technology head and Super Admins can change passwords' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- 3. Catalogues
-- ---------------------------------------------------------------------------
alter table public.onboarded_brands add column app_integration boolean not null default false;
-- Catalogue is now Done or Not done; "half done" counts as not done.
update public.onboarded_brands set catalogue_status = 'pending' where catalogue_status = 'half_done';

/** Catalogue rows: onboarded brands the caller may see (their own brands; every brand for
    the BR head, Super Admins and the Operations catalogue team). No partner credentials. */
create or replace function public.catalogue_rows()
returns table (brand_id uuid, brand_name text, list_id uuid, catalogue_done boolean, app_integration boolean,
               onboarded_on date, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.brand_id, b.name, b.list_id, o.catalogue_status = 'done', o.app_integration, o.onboarded_on, o.updated_at
  from onboarded_brands o join brands b on b.id = o.brand_id
  where public.is_catalogue_team() or public.can_view_brand(o.brand_id)
  order by (o.catalogue_status = 'done'), b.name;
$$;

/** Set a brand's catalogue (Done / Not done) and app integration (Yes / No). When the
    catalogue becomes done, a partner waiting for it moves to "ready to onboard". */
create or replace function public.set_catalogue(p_brand uuid, p_done boolean, p_app boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_catalogue_team() or public.can_view_brand(p_brand)) then
    raise exception 'Brand not found' using errcode = '42501';
  end if;
  if p_done is null or p_app is null then raise exception 'Choose catalogue and app integration'; end if;
  update onboarded_brands set catalogue_status = case when p_done then 'done' else 'pending' end::public.catalogue_status,
         app_integration = p_app
  where brand_id = p_brand;
  if not found then raise exception 'This brand is not onboarded'; end if;
  if p_done then
    perform set_config('snazzl.credential_rpc', 'on', true);
    update partner_credentials set status = 'ready_to_onboard' where brand_id = p_brand and status = 'details_needed';
    perform set_config('snazzl.credential_rpc', 'off', true);
  end if;
end $$;

/** Add a brand directly as onboarded (from Onboarded brands or Catalogues). Every field is
    required. Creates the brand (owned by p_owner), its stage history, its onboarded record
    and its partner record (for Technology). */
create or replace function public.add_onboarded_brand(
  p_name text, p_owner uuid, p_category public.brand_category, p_contact text, p_area text, p_map_link text,
  p_onboarded_on date, p_agreement text, p_commission numeric, p_catalogue_done boolean, p_app_integration boolean)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_list uuid; v_brand uuid;
begin
  if p_category is null or p_onboarded_on is null or p_commission is null or p_catalogue_done is null or p_app_integration is null
     or length(trim(coalesce(p_name, ''))) = 0 or length(trim(coalesce(p_contact, ''))) = 0 or length(trim(coalesce(p_area, ''))) = 0
     or length(trim(coalesce(p_map_link, ''))) = 0 or length(trim(coalesce(p_agreement, ''))) = 0 then
    raise exception 'Fill in every field';
  end if;
  v_list := public.brand_list_for_owner(p_owner);   -- checks who may add for whom
  if exists (select 1 from brands where lower(trim(name)) = lower(trim(p_name))) then
    raise exception 'A brand with this name already exists' using errcode = '23505';
  end if;
  perform set_config('snazzl.stage_change', 'on', true);
  insert into brands (list_id, name, remarks, location, created_by)
  values (v_list, trim(p_name), 'Added directly as onboarded', trim(p_area), auth.uid()) returning id into v_brand;
  update brands set stage = 'onboarded' where id = v_brand;
  perform set_config('snazzl.stage_change', 'off', true);
  insert into brand_stage_history (brand_id, changed_by, old_stage, new_stage, remark)
  values (v_brand, auth.uid(), 'not_set', 'onboarded', 'Added directly as onboarded');
  insert into onboarded_brands (brand_id, category, contact, area, map_link, onboarded_on, agreement, commission_pct, catalogue_status, app_integration)
  values (v_brand, p_category, trim(p_contact), trim(p_area), trim(p_map_link), p_onboarded_on, trim(p_agreement), p_commission,
          case when p_catalogue_done then 'done' else 'pending' end::public.catalogue_status, p_app_integration);
  insert into partner_credentials (brand_id, contact_name, status)
  values (v_brand, trim(p_contact), case when p_catalogue_done then 'ready_to_onboard' else 'details_needed' end::public.partner_status);
  insert into brand_events (brand_id, user_id, kind, occurred_on) values (v_brand, p_owner, 'onboarded', p_onboarded_on);
  return v_brand;
end $$;

revoke execute on function
  public.brand_list_for_owner(uuid), public.is_tech_head(), public.can_manage_partner_access(), public.catalogue_rows(),
  public.set_catalogue(uuid, boolean, boolean),
  public.add_onboarded_brand(text, uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean)
from public, anon;
grant execute on function
  public.brand_list_for_owner(uuid), public.is_tech_head(), public.can_manage_partner_access(), public.catalogue_rows(),
  public.set_catalogue(uuid, boolean, boolean),
  public.add_onboarded_brand(text, uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean)
to authenticated, service_role;
