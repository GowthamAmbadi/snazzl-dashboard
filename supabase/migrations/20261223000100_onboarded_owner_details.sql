-- Onboarded brands: the brand owner's name, phone and personal email.
--   * Required whenever a brand is onboarded (added directly or moved from Brand acquisition)
--     and when an onboarded brand is edited. Brands onboarded earlier start blank and are
--     filled in on their next edit.

alter table public.onboarded_brands
  add column owner_name  text not null default '' check (length(owner_name) <= 200),
  add column owner_phone text not null default '' check (length(owner_phone) <= 60),
  add column owner_email text not null default '' check (
    length(owner_email) <= 254 and (owner_email = '' or owner_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));

-- ---------------------------------------------------------------------------
-- Add an onboarded brand directly: now with the owner's details.
-- ---------------------------------------------------------------------------
drop function public.add_onboarded_brand(text, uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean);

create or replace function public.add_onboarded_brand(
  p_name text, p_owner uuid, p_category public.brand_category, p_contact text, p_area text, p_map_link text,
  p_onboarded_on date, p_agreement text, p_commission numeric, p_catalogue_done boolean, p_app_integration boolean,
  p_owner_name text, p_owner_phone text, p_owner_email text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_list uuid; v_brand uuid;
begin
  if p_category is null or p_onboarded_on is null or p_commission is null or p_catalogue_done is null or p_app_integration is null
     or length(trim(coalesce(p_name, ''))) = 0 or length(trim(coalesce(p_contact, ''))) = 0 or length(trim(coalesce(p_area, ''))) = 0
     or length(trim(coalesce(p_map_link, ''))) = 0 or length(trim(coalesce(p_agreement, ''))) = 0
     or length(trim(coalesce(p_owner_name, ''))) = 0 or length(trim(coalesce(p_owner_phone, ''))) = 0
     or length(trim(coalesce(p_owner_email, ''))) = 0 then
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
  insert into onboarded_brands (brand_id, category, contact, area, map_link, onboarded_on, agreement, commission_pct, catalogue_status,
                                app_integration, owner_name, owner_phone, owner_email)
  values (v_brand, p_category, trim(p_contact), trim(p_area), trim(p_map_link), p_onboarded_on, trim(p_agreement), p_commission,
          case when p_catalogue_done then 'done' else 'pending' end::public.catalogue_status, p_app_integration,
          trim(p_owner_name), trim(p_owner_phone), lower(trim(p_owner_email)));
  insert into partner_credentials (brand_id, contact_name, status)
  values (v_brand, trim(p_contact), case when p_catalogue_done then 'ready_to_onboard' else 'details_needed' end::public.partner_status);
  insert into brand_events (brand_id, user_id, kind, occurred_on) values (v_brand, p_owner, 'onboarded', p_onboarded_on);
  return v_brand;
end $$;

-- ---------------------------------------------------------------------------
-- Move a lead to onboarded: now with the owner's details.
-- ---------------------------------------------------------------------------
drop function public.onboard_brand(uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text);

create or replace function public.onboard_brand(
  p_brand uuid, p_category public.brand_category, p_contact text, p_area text, p_map_link text,
  p_onboarded_on date, p_agreement text, p_commission numeric, p_catalogue_done boolean, p_app_integration boolean,
  p_owner_name text, p_owner_phone text, p_owner_email text, p_remark text default '')
returns void
language plpgsql security definer set search_path = public as $$
declare
  b        brands%rowtype;
  v_owner  uuid;
  v_remark text := coalesce(nullif(trim(coalesce(p_remark, '')), ''), 'Onboarded');
begin
  if not public.can_view_brand(p_brand) then
    raise exception 'Brand not found' using errcode = '42501';
  end if;
  if p_category is null or p_onboarded_on is null or p_commission is null or p_catalogue_done is null or p_app_integration is null
     or length(trim(coalesce(p_contact, ''))) = 0 or length(trim(coalesce(p_area, ''))) = 0
     or length(trim(coalesce(p_map_link, ''))) = 0 or length(trim(coalesce(p_agreement, ''))) = 0
     or length(trim(coalesce(p_owner_name, ''))) = 0 or length(trim(coalesce(p_owner_phone, ''))) = 0
     or length(trim(coalesce(p_owner_email, ''))) = 0 then
    raise exception 'Fill in every field';
  end if;
  if p_commission < 0 or p_commission > 100 then
    raise exception 'Commission must be between 0 and 100%%';
  end if;
  if p_onboarded_on > public.today_ist() + 31 then
    raise exception 'The onboarded date is too far in the future';
  end if;

  select * into b from brands where id = p_brand for update;
  if b.stage in ('onboarded', 'catalogue_uploaded') then
    raise exception 'This brand is already onboarded';
  end if;
  if b.stage = 'denied_partnership' then
    raise exception 'This brand denied the partnership; change its stage first';
  end if;

  perform set_config('snazzl.stage_change', 'on', true);
  update brands set stage = 'onboarded', remarks = v_remark where id = p_brand;
  perform set_config('snazzl.stage_change', 'off', true);
  insert into brand_stage_history (brand_id, changed_by, old_stage, new_stage, remark)
  values (p_brand, auth.uid(), b.stage, 'onboarded', v_remark);

  insert into onboarded_brands (brand_id, category, contact, area, map_link, onboarded_on, agreement, commission_pct, catalogue_status,
                                app_integration, owner_name, owner_phone, owner_email)
  values (p_brand, p_category, trim(p_contact), trim(p_area), trim(p_map_link), p_onboarded_on, trim(p_agreement), p_commission,
          case when p_catalogue_done then 'done' else 'pending' end::public.catalogue_status, p_app_integration,
          trim(p_owner_name), trim(p_owner_phone), lower(trim(p_owner_email)))
  on conflict (brand_id) do update set
    category = excluded.category, contact = excluded.contact, area = excluded.area, map_link = excluded.map_link,
    onboarded_on = excluded.onboarded_on, agreement = excluded.agreement, commission_pct = excluded.commission_pct,
    catalogue_status = excluded.catalogue_status, app_integration = excluded.app_integration,
    owner_name = excluded.owner_name, owner_phone = excluded.owner_phone, owner_email = excluded.owner_email;

  insert into partner_credentials (brand_id, brand_name, contact_name, phone, map_link, status)
  values (p_brand, b.name, trim(p_contact), b.phone, trim(p_map_link),
          case when p_catalogue_done then 'ready_to_onboard' else 'details_needed' end::public.partner_status)
  on conflict (brand_id) do nothing;

  select case when count(*) = 1 then min(user_id::text)::uuid end into v_owner
  from brand_list_members where list_id = b.list_id;
  insert into brand_events (brand_id, user_id, kind, occurred_on)
  values (p_brand, coalesce(v_owner, auth.uid()), 'onboarded', p_onboarded_on);
end $$;

revoke execute on function
  public.add_onboarded_brand(text, uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text, text, text),
  public.onboard_brand(uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text, text, text, text)
from public, anon;
grant execute on function
  public.add_onboarded_brand(text, uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text, text, text),
  public.onboard_brand(uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text, text, text, text)
to authenticated, service_role;
