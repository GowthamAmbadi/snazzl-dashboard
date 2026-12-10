-- Budgets and money are for Super Admins only.
--   * Only Super Admins see budgets (no Finance, no department heads), the full expense list,
--     salaries and receipts of others; only they record payments, mark claims paid, manage
--     categories and receive budget alerts.
--   * Heads still approve or reject their own team's claims (they see those claims, never
--     budgets). A head's own claim, and any claim with no head to decide it, goes to the
--     Super Admin. Everyone still sees and submits their own claims.
--   * Super Admins can now correct or delete any expense, paid ones included (a typo in a
--     recorded payment used to be impossible to fix). Closed periods stay locked.

-- The two helpers every money rule uses: now Super Admin only.
create or replace function public.can_see_salaries() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin();
$$;

create or replace function public.can_view_money(dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin();
$$;

-- Expense rules: as before, except Super Admins mark paid (not Finance) and may correct or
-- delete paid and approved records.
create or replace function public.expenses_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  trusted   boolean := public.is_trusted_context();
  money_mgr boolean := public.can_see_salaries();   -- Super Admin
begin
  if tg_op = 'DELETE' then
    if not trusted then
      if public.is_date_locked(old.expense_date) then
        raise exception 'This period is closed; its records are locked' using errcode = '42501';
      end if;
      if old.status = 'paid' and not money_mgr then
        raise exception 'Paid records cannot be deleted' using errcode = '42501';
      end if;
      if not (money_mgr or (old.submitted_by = auth.uid() and old.status in ('submitted', 'rejected'))) then
        raise exception 'You can only withdraw your own claim before it is approved' using errcode = '42501';
      end if;
    end if;
    return old;
  end if;

  -- Project must belong to the department.
  if new.project_id is not null and not exists (
       select 1 from projects where id = new.project_id and department_id = new.department_id) then
    raise exception 'The project does not belong to this department';
  end if;
  if not exists (select 1 from expense_categories where id = new.category_id and (active or tg_op = 'UPDATE')) then
    raise exception 'Choose an active category';
  end if;
  new.updated_at := now();

  if tg_op = 'INSERT' then
    if trusted then return new; end if;
    if public.is_date_locked(new.expense_date) then
      raise exception 'That date is in a closed period; ask the Super Admin to reopen it' using errcode = '42501';
    end if;
    if new.expense_date > public.today_ist() + 31 then
      raise exception 'The date is too far in the future';
    end if;
    if public.is_salary_category(new.category_id) and not money_mgr then
      raise exception 'Only the Super Admin can record salaries' using errcode = '42501';
    end if;
    if not money_mgr then
      new.submitted_by := auth.uid();
      if not public.is_member_of(new.department_id) then
        raise exception 'You can only submit expenses for your own department' using errcode = '42501';
      end if;
    end if;
    new.approver_id := null; new.decided_at := null; new.rejection_reason := null;
    if new.status = 'paid' then
      -- Past payment entered from records: Super Admin only.
      if not money_mgr then raise exception 'Only the Super Admin can record payments' using errcode = '42501'; end if;
      new.historical := true;
      new.paid_by := auth.uid();
      new.paid_at := now();
    else
      if new.status <> 'submitted' then raise exception 'New expenses start as Submitted'; end if;
      new.historical := false; new.paid_by := null; new.paid_at := null;
    end if;
    return new;
  end if;

  -- UPDATE
  if trusted then return new; end if;
  if public.is_date_locked(old.expense_date) or public.is_date_locked(new.expense_date) then
    raise exception 'This period is closed; its records are locked' using errcode = '42501';
  end if;
  if old.status = 'paid' and not money_mgr then
    raise exception 'Paid records cannot be changed' using errcode = '42501';
  end if;
  new.submitted_by := old.submitted_by;
  new.historical := old.historical;

  if new.status is distinct from old.status then
    if old.status = 'submitted' and new.status in ('approved', 'rejected') then
      if not public.can_decide_expense(old) then
        raise exception 'You cannot approve or reject this expense (nobody approves their own; a head''s own expense goes to the Super Admin)'
          using errcode = '42501';
      end if;
      new.approver_id := auth.uid();
      new.decided_at := now();
      if new.status = 'approved' then new.rejection_reason := null; end if;
    elsif old.status = 'approved' and new.status = 'paid' then
      if not money_mgr then
        raise exception 'Only the Super Admin can mark an expense paid' using errcode = '42501';
      end if;
      new.paid_by := auth.uid();
      new.paid_at := now();
    elsif old.status = 'rejected' and new.status = 'submitted' then
      if old.submitted_by <> auth.uid() then
        raise exception 'Only the person who submitted it can resubmit' using errcode = '42501';
      end if;
      new.approver_id := null; new.decided_at := null; new.rejection_reason := null;
    else
      raise exception 'An expense cannot go from % to %', old.status, new.status;
    end if;
  else
    -- Content edits: the submitter while Submitted/Rejected, or the Super Admin at any time.
    if not (money_mgr or (old.submitted_by = auth.uid() and old.status in ('submitted', 'rejected'))) then
      if (new.amount, new.expense_date, new.category_id, new.department_id, new.project_id, new.payee, new.note)
         is distinct from (old.amount, old.expense_date, old.category_id, old.department_id, old.project_id, old.payee, old.note)
         or new.receipt_path is distinct from old.receipt_path then
        raise exception 'Only the submitter can edit a claim, and only before it is approved' using errcode = '42501';
      end if;
    end if;
    if public.is_salary_category(new.category_id) and not money_mgr then
      raise exception 'Only the Super Admin can record salaries' using errcode = '42501';
    end if;
    -- Decision fields only change through status transitions.
    new.approver_id := old.approver_id; new.decided_at := old.decided_at;
    new.paid_by := old.paid_by; new.paid_at := old.paid_at;
    if old.status = 'approved' and not money_mgr
       and (new.amount, new.category_id, new.department_id) is distinct from (old.amount, old.category_id, old.department_id) then
      raise exception 'An approved expense cannot change amount, category or department' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Closing a period: Super Admin (was Finance).
create or replace function public.close_period(p_kind public.period_kind, p_start date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_start date; v_end date; v_id uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can close a period' using errcode = '42501';
  end if;
  if p_kind = 'week' then
    v_start := public.week_start(p_start); v_end := v_start + 6;
  else
    v_start := date_trunc('month', p_start)::date; v_end := (v_start + interval '1 month')::date - 1;
  end if;
  if v_end >= public.today_ist() then
    raise exception 'A period can only be closed after it has ended';
  end if;
  if exists (select 1 from expenses where expense_date between v_start and v_end and status in ('submitted', 'approved')) then
    raise exception 'Settle or reject the open expenses in this period first';
  end if;
  insert into settlement_periods (kind, start_date, end_date) values (p_kind, v_start, v_end) returning id into v_id;
  return v_id;
end $$;

-- Budget alerts at 80% and 100%: Super Admins only.
create or replace function public.check_budget_alerts(p_dept uuid, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_budget numeric; v_all numeric; v_name text; lvl integer;
  v_key text := coalesce(p_dept::text, 'company');
begin
  select amount into v_budget from budgets
  where department_id is not distinct from p_dept and project_id is null and month = p_month;
  if v_budget is null or v_budget <= 0 then return; end if;
  select coalesce(sum(e.amount), 0) into v_all
  from expenses e
  where e.department_id is not distinct from p_dept and e.status in ('approved', 'paid')
    and e.expense_date >= p_month and e.expense_date < (p_month + interval '1 month')::date;
  v_name := coalesce((select name from departments where id = p_dept), 'Company-wide');
  foreach lvl in array array[80, 100] loop
    if v_all >= v_budget * lvl / 100.0 then
      perform public.notify(p.id, 'budget_alert',
        v_name || ' budget ' || case when lvl = 100 then 'reached' else 'at 80%' end,
        to_char(p_month, 'Mon YYYY') || ': ' || round(100 * v_all / v_budget) || '% used', '/budget',
        'budget:' || v_key || ':' || p_month || ':' || lvl || ':' || p.id)
      from profiles p where p.active and p.is_super_admin;
    end if;
  end loop;
end $$;

-- New claims: heads are sent to their Approvals tab; Super Admins to the Budget page.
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
      perform public.notify(m.user_id, 'expense_submitted', 'Expense to approve: ' || v_amt, new.payee, '/approvals')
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
