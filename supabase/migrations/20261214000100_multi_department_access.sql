-- Several departments per person, several heads per department.
--   * A person may belong to many departments (department_members already allowed it) and
--     head any of them.
--   * A department may have more than one head. Each head has the full head powers there.
--   * Invitations can carry several departments, each with or without "head".
--   * Notifications that went to "the head" now go to every head of the department.
-- Unchanged on purpose: a head's own expense is still decided by the Super Admin (a co-head
-- does not approve it), and nobody decides on their own expense.

-- ---------------------------------------------------------------------------
-- Several heads per department
-- ---------------------------------------------------------------------------
drop index if exists public.department_members_one_head;

/** Makes p_user a head of p_department (adding them to it if needed). Other heads stay. */
create or replace function public.set_department_head(p_department uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can choose department heads' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception 'Choose a person to make head';
  end if;
  insert into department_members (user_id, department_id, is_head) values (p_user, p_department, true)
  on conflict (user_id, department_id) do update set is_head = true;
end $$;

/** Removes head powers from p_user in p_department; they stay a member. */
create or replace function public.remove_department_head(p_department uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can choose department heads' using errcode = '42501';
  end if;
  update department_members set is_head = false where department_id = p_department and user_id = p_user;
end $$;

revoke execute on function public.remove_department_head(uuid, uuid) from public, anon;
grant execute on function public.remove_department_head(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Invitations with several departments
-- ---------------------------------------------------------------------------
alter table public.invitations
  add column department_ids      uuid[] not null default '{}',
  add column head_department_ids uuid[] not null default '{}';

alter table public.invitations
  add constraint invitations_heads_are_members check (head_department_ids <@ department_ids);

create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv      invitations%rowtype;
  r        public.app_role;
  d        uuid;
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

  -- Every department on the invitation (the single column and the list); deleted ones skipped.
  -- Becoming head no longer replaces the department's existing heads.
  for d in
    select distinct x from unnest(array_append(inv.department_ids, inv.department_id)) as x
    where x is not null and exists (select 1 from departments where id = x)
  loop
    insert into department_members (user_id, department_id, is_head)
    values (new.id, d, d = any(inv.head_department_ids) or (d = inv.department_id and inv.is_head))
    on conflict do nothing;
  end loop;

  foreach r in array inv.roles loop
    insert into user_roles (user_id, role, granted_by) values (new.id, r, inv.invited_by) on conflict do nothing;
  end loop;
  update invitations set accepted_at = now() where id = inv.id;
  return new;
end $$;

revoke execute on function public.handle_new_auth_user() from authenticated, anon, public;

-- ---------------------------------------------------------------------------
-- Notifications go to every head
-- ---------------------------------------------------------------------------
-- Tasks: a blocked task tells every head of its department (not the person who blocked it);
-- with no head at all, the Super Admin is told.
create or replace function public.tasks_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_link  text := '/tasks/' || new.id;
  v_who   text;
  v_heads integer;
begin
  if new.project_id is not null and new.assignee_id is not null then
    insert into project_members (project_id, user_id) values (new.project_id, new.assignee_id)
    on conflict do nothing;
  end if;

  if new.assignee_id is not null and new.assignee_id is distinct from auth.uid()
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform public.notify(new.assignee_id, 'task_assigned', 'New task: ' || new.title,
      case when new.due_date is not null then 'Due ' || to_char(new.due_date, 'DD Mon YYYY') else '' end,
      v_link);
  end if;

  if new.status = 'blocked' and (tg_op = 'INSERT' or old.status is distinct from 'blocked') then
    select coalesce(nullif(full_name, ''), email) into v_who from profiles where id = new.assignee_id;
    select count(*) into v_heads from department_members where department_id = new.department_id and is_head;
    if v_heads > 0 then
      perform public.notify(m.user_id, 'task_blocked', 'Blocked: ' || new.title,
        coalesce(v_who, 'Someone') || ' marked this task blocked', v_link)
      from department_members m
      where m.department_id = new.department_id and m.is_head and m.user_id is distinct from auth.uid();
    else
      perform public.notify(p.id, 'task_blocked', 'Blocked: ' || new.title,
        coalesce(v_who, 'Someone') || ' marked this task blocked', v_link)
      from profiles p where p.is_super_admin and p.active and p.id is distinct from auth.uid();
    end if;
  end if;
  return new;
end $$;

-- Expenses: a new claim goes to every head of the department; to the Super Admin when the
-- submitter is a head there, the department has no head, it is a salary, or it is company-wide.
create or replace function public.expenses_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_link text := '/claims'; v_amt text := '₹' || to_char(new.amount, 'FM99,99,99,99,990.00');
  v_to_heads boolean;
begin
  if tg_op = 'INSERT' and new.status = 'submitted' then
    v_to_heads := new.department_id is not null
      and not public.is_salary_category(new.category_id)
      and not public.user_is_head_of(new.submitted_by, new.department_id)
      and exists (select 1 from department_members where department_id = new.department_id and is_head);
    if v_to_heads then
      perform public.notify(m.user_id, 'expense_submitted', 'Expense to approve: ' || v_amt, new.payee, '/budget?view=overall&status=submitted')
      from department_members m where m.department_id = new.department_id and m.is_head and m.user_id <> new.submitted_by;
    else
      perform public.notify(p.id, 'expense_submitted', 'Expense to approve: ' || v_amt, new.payee, '/budget?view=overall&status=submitted')
      from profiles p where p.is_super_admin and p.active and p.id <> new.submitted_by;
    end if;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.notify(new.submitted_by, 'expense_approved', 'Approved: ' || v_amt, new.payee, v_link);
    elsif new.status = 'rejected' then
      perform public.notify(new.submitted_by, 'expense_rejected', 'Rejected: ' || v_amt, coalesce(new.rejection_reason, ''), v_link);
    elsif new.status = 'paid' then
      perform public.notify(new.submitted_by, 'expense_paid', 'Paid: ' || v_amt, new.payee, v_link);
    end if;
  end if;
  if new.status in ('approved', 'paid') then
    perform public.check_budget_alerts(new.department_id, date_trunc('month', new.expense_date)::date);
  end if;
  return new;
end $$;

-- Budget alerts at 80% and 100%: Finance and the Super Admin see the full amount; every head
-- of the department sees the non-salary share. Company-wide (null) has no heads.
create or replace function public.check_budget_alerts(p_dept uuid, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_budget numeric; v_all numeric; v_nonsal numeric; v_name text; lvl integer;
  v_key text := coalesce(p_dept::text, 'company');
begin
  select amount into v_budget from budgets
  where department_id is not distinct from p_dept and project_id is null and month = p_month;
  if v_budget is null or v_budget <= 0 then return; end if;
  select coalesce(sum(e.amount), 0), coalesce(sum(e.amount) filter (where not c.is_salary), 0)
    into v_all, v_nonsal
  from expenses e join expense_categories c on c.id = e.category_id
  where e.department_id is not distinct from p_dept and e.status in ('approved', 'paid')
    and e.expense_date >= p_month and e.expense_date < (p_month + interval '1 month')::date;
  v_name := coalesce((select name from departments where id = p_dept), 'Company-wide');

  foreach lvl in array array[80, 100] loop
    if v_all >= v_budget * lvl / 100.0 then
      perform public.notify(p.id, 'budget_alert',
        v_name || ' budget ' || case when lvl = 100 then 'reached' else 'at 80%' end,
        to_char(p_month, 'Mon YYYY') || ': ' || round(100 * v_all / v_budget) || '% used', '/budget',
        'budget:' || v_key || ':' || p_month || ':' || lvl || ':' || p.id)
      from profiles p
      where p.active and (p.is_super_admin or exists (select 1 from user_roles r where r.user_id = p.id and r.role = 'finance'));
    end if;
    if p_dept is not null and v_nonsal >= v_budget * lvl / 100.0 then
      perform public.notify(m.user_id, 'budget_alert',
        v_name || ' budget ' || case when lvl = 100 then 'reached' else 'at 80%' end,
        to_char(p_month, 'Mon YYYY') || ': ' || round(100 * v_nonsal / v_budget) || '% used', '/budget',
        'budget:' || v_key || ':' || p_month || ':' || lvl || ':' || m.user_id)
      from department_members m where m.department_id = p_dept and m.is_head;
    end if;
  end loop;
end $$;
