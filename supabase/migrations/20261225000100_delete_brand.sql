-- Deleting a brand (from Onboarded brands): the Business Relations head and Super Admins only.
--   * Removes the brand with its onboarded record, stage history and target counts. Stage
--     history is otherwise append-only, so the delete goes through this function, which
--     allows it for this one brand only.
--   * The partner record (Partner access, for Technology) is kept, unlinked, as before.
--   * A copy of what was deleted (brand, onboarded record, history), the reason and who did it
--     go into the audit log, so a deletion can always be traced.
--   * The MOU file is removed from storage by the app after this succeeds.

create or replace function public.history_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and (public.is_trusted_context()
       or coalesce(current_setting('snazzl.brand_delete', true), '') = old.brand_id::text) then
    return old;
  end if;
  raise exception 'Stage history cannot be changed or deleted' using errcode = '42501';
end $$;

create or replace function public.delete_brand(p_brand uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  b  brands%rowtype;
begin
  if not public.is_br_manager() then
    raise exception 'Only the Business Relations head and Super Admins can delete brands' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Write why it is being deleted';
  end if;
  select * into b from brands where id = p_brand for update;
  if not found then raise exception 'Brand not found'; end if;

  insert into audit_log (actor_id, action, table_name, row_id, before, after)
  values (auth.uid(), 'delete', 'brands', p_brand::text,
          jsonb_build_object(
            'brand', to_jsonb(b),
            'onboarded', (select to_jsonb(o) from onboarded_brands o where o.brand_id = p_brand),
            'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.changed_at) from brand_stage_history h where h.brand_id = p_brand), '[]'::jsonb)),
          jsonb_build_object('reason', trim(p_reason)));

  perform set_config('snazzl.brand_delete', p_brand::text, true);
  delete from brands where id = p_brand;
  perform set_config('snazzl.brand_delete', '', true);
end $$;

revoke execute on function public.delete_brand(uuid, text) from public, anon;
grant execute on function public.delete_brand(uuid, text) to authenticated, service_role;
