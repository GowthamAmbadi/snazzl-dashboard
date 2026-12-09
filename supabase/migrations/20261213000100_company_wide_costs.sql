-- Company-wide costs: expenses and budgets that belong to no department (rent, electricity,
-- legal, company software). Stored with department_id = null.
--
-- The existing rules already treat a null department safely:
--   * reading:    is_head_of(null) is false, so only Finance, the Super Admin (and the submitter) see them;
--   * recording:  is_member_of(null) is false, so only Finance and the Super Admin can add them;
--   * approving:  no head, so only the Super Admin decides (and never on their own);
--   * budgets:    can_view_money(null) = Finance or Super Admin; only the Super Admin sets them;
--   * projects:   a project must belong to the expense's department, so company-wide rows have none.

alter table public.expenses alter column department_id drop not null;
alter table public.budgets  alter column department_id drop not null;

-- One company-wide budget per month (the existing unique index treats nulls as distinct).
create unique index budgets_company_month_key on public.budgets (month)
  where department_id is null and project_id is null;

-- Budget alerts at 80% and 100%, now also for the company-wide budget (Finance and the
-- Super Admin only: there is no head). Same behaviour as before for departments.
create or replace function public.check_budget_alerts(p_dept uuid, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_budget numeric; v_all numeric; v_nonsal numeric; v_name text; lvl integer; v_head uuid;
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
      select user_id into v_head from department_members where department_id = p_dept and is_head;
      if v_head is not null then
        perform public.notify(v_head, 'budget_alert',
          v_name || ' budget ' || case when lvl = 100 then 'reached' else 'at 80%' end,
          to_char(p_month, 'Mon YYYY') || ': ' || round(100 * v_nonsal / v_budget) || '% used', '/budget',
          'budget:' || v_key || ':' || p_month || ':' || lvl || ':' || v_head);
      end if;
    end if;
  end loop;
end $$;
