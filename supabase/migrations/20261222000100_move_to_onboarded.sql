-- "Move to onboarded" from Brand acquisition, in one step, with every onboarding detail.
--   * onboard_brand: the lead's owner(s), the BR head and Super Admins. Sets the stage to
--     Onboarded (with a remark in the history), fills in the onboarded record, creates the
--     partner record for Technology and counts towards the owner's "onboarded" target.
--   * move_brand_back_to_leads: the BR head and Super Admins, for mistakes. Restores the stage
--     the brand had before, removes the onboarded record and the target count. The history
--     keeps both moves.

create or replace function public.onboard_brand(
  p_brand uuid, p_category public.brand_category, p_contact text, p_area text, p_map_link text,
  p_onboarded_on date, p_agreement text, p_commission numeric, p_catalogue_done boolean, p_app_integration boolean,
  p_remark text default '')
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
     or length(trim(coalesce(p_map_link, ''))) = 0 or length(trim(coalesce(p_agreement, ''))) = 0 then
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

  -- A record may be left over from an earlier onboarding; it is replaced with these details.
  insert into onboarded_brands (brand_id, category, contact, area, map_link, onboarded_on, agreement, commission_pct, catalogue_status, app_integration)
  values (p_brand, p_category, trim(p_contact), trim(p_area), trim(p_map_link), p_onboarded_on, trim(p_agreement), p_commission,
          case when p_catalogue_done then 'done' else 'pending' end::public.catalogue_status, p_app_integration)
  on conflict (brand_id) do update set
    category = excluded.category, contact = excluded.contact, area = excluded.area, map_link = excluded.map_link,
    onboarded_on = excluded.onboarded_on, agreement = excluded.agreement, commission_pct = excluded.commission_pct,
    catalogue_status = excluded.catalogue_status, app_integration = excluded.app_integration;

  -- Partner record for Technology (an earlier, unlinked record with this name is relinked).
  insert into partner_credentials (brand_id, brand_name, contact_name, phone, map_link, status)
  values (p_brand, b.name, trim(p_contact), b.phone, trim(p_map_link),
          case when p_catalogue_done then 'ready_to_onboard' else 'details_needed' end::public.partner_status)
  on conflict (brand_id) do nothing;

  -- The onboarding counts for the brand's owner (or whoever moved it, on a shared list).
  select case when count(*) = 1 then min(user_id::text)::uuid end into v_owner
  from brand_list_members where list_id = b.list_id;
  insert into brand_events (brand_id, user_id, kind, occurred_on)
  values (p_brand, coalesce(v_owner, auth.uid()), 'onboarded', p_onboarded_on);
end $$;

create or replace function public.move_brand_back_to_leads(p_brand uuid, p_remark text)
returns public.brand_stage
language plpgsql security definer set search_path = public as $$
declare
  b       brands%rowtype;
  v_prev  public.brand_stage;
begin
  if not public.is_br_manager() then
    raise exception 'Only the Business Relations head and Super Admins can move a brand back' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_remark, ''))) = 0 then
    raise exception 'Write why it is moving back';
  end if;
  select * into b from brands where id = p_brand for update;
  if not found then raise exception 'Brand not found'; end if;
  if b.stage not in ('onboarded', 'catalogue_uploaded') then
    raise exception 'This brand is not onboarded';
  end if;

  -- The stage it had before it was last moved into Onboarded.
  select h.old_stage into v_prev from brand_stage_history h
  where h.brand_id = p_brand and h.new_stage = 'onboarded' and h.old_stage not in ('onboarded', 'catalogue_uploaded')
  order by h.changed_at desc limit 1;
  v_prev := coalesce(v_prev, 'not_set');

  perform set_config('snazzl.stage_change', 'on', true);
  update brands set stage = v_prev, remarks = trim(p_remark) where id = p_brand;
  perform set_config('snazzl.stage_change', 'off', true);
  insert into brand_stage_history (brand_id, changed_by, old_stage, new_stage, remark)
  values (p_brand, auth.uid(), b.stage, v_prev, trim(p_remark));

  delete from onboarded_brands where brand_id = p_brand;
  delete from brand_events where brand_id = p_brand and kind = 'onboarded';
  -- An untouched partner record is removed; one Technology has worked on is kept (unlinked),
  -- and is linked again if the brand is onboarded later.
  delete from partner_credentials
  where brand_id = p_brand and not has_password and email = '' and status <> 'onboarded';
  update partner_credentials set brand_id = null where brand_id = p_brand;
  return v_prev;
end $$;

revoke execute on function
  public.onboard_brand(uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text),
  public.move_brand_back_to_leads(uuid, text)
from public, anon;
grant execute on function
  public.onboard_brand(uuid, public.brand_category, text, text, text, date, text, numeric, boolean, boolean, text),
  public.move_brand_back_to_leads(uuid, text)
to authenticated, service_role;
