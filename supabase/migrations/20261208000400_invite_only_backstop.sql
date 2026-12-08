-- Backstop for invite-only sign-in. The "Before User Created" auth hook gives a friendly
-- message, but it is a dashboard setting and does not cover every way an account can be
-- created. This trigger refuses, inside the database, to create any auth user who is not
-- invited or not on the company domain, so no profile (and no access) can ever exist for them.
create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv      invitations%rowtype;
  r        public.app_role;
  v_email  text := lower(coalesce(new.email, ''));
  v_domain text;
begin
  select lower(company_domain) into v_domain from app_settings where id = 1;
  if v_domain is not null and v_email not like ('%@' || v_domain) then
    raise exception 'snazzl: % is not a company account', v_email using errcode = '42501';
  end if;

  select * into inv from invitations where email = v_email limit 1;
  if inv.id is null then
    raise exception 'snazzl: % has not been invited', v_email using errcode = '42501';
  end if;

  insert into profiles (id, email, full_name, avatar_url, is_super_admin)
  values (
    new.id, v_email,
    coalesce(nullif(inv.full_name, ''), new.raw_user_meta_data ->> 'full_name',
             new.raw_user_meta_data ->> 'name', split_part(v_email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url',
    inv.make_super_admin)
  on conflict (id) do nothing;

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
  return new;
end $$;

revoke execute on function public.handle_new_auth_user() from authenticated, anon, public;
