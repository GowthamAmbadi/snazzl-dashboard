-- Snazzl Phase 3: budgets, expenses/settlements (records payments only; never moves money),
-- settlement periods, receipts, performance reviews.
--
-- Visibility of money:
--   Super Admin, Finance: every money record, including salaries.
--   Department head:      their department's records, EXCEPT salary records.
--   Everyone:             their own expense claims.
-- Salary rows never reach anyone else, so every total, drill-down and export built on
-- these tables (all of which run under RLS) leaves them out automatically.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.expense_status as enum ('submitted', 'approved', 'rejected', 'paid');
create type public.period_kind    as enum ('week', 'month');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  is_salary   boolean not null default false,
  active      boolean not null default true,
  sort_order  integer not null default 100,
  created_at  timestamptz not null default now()
);
create unique index expense_categories_name_key on public.expense_categories (lower(name));

insert into public.expense_categories (name, is_salary, sort_order) values
  ('Vendor payments', false, 10),
  ('Software and subscriptions', false, 20),
  ('Marketing and ads', false, 30),
  ('Travel', false, 40),
  ('Reimbursements', false, 50),
  ('Office and operations', false, 60),
  ('Salaries', true, 70),
  ('Other', false, 80);

create table public.budgets (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.departments (id) on delete restrict,
  project_id     uuid references public.projects (id) on delete cascade,
  month          date not null check (extract(day from month) = 1),
  amount         numeric(14,2) not null check (amount >= 0),
  set_by         uuid references public.profiles (id) default auth.uid(),
  updated_at     timestamptz not null default now()
);
create unique index budgets_dept_month_key on public.budgets (department_id, month) where project_id is null;
create unique index budgets_project_month_key on public.budgets (project_id, month) where project_id is not null;

create table public.expenses (
  id                uuid primary key default gen_random_uuid(),
  amount            numeric(14,2) not null check (amount > 0 and amount < 100000000000),
  expense_date      date not null,
  category_id       uuid not null references public.expense_categories (id) on delete restrict,
  department_id     uuid not null references public.departments (id) on delete restrict,
  project_id        uuid references public.projects (id) on delete restrict,
  payee             text not null check (length(trim(payee)) > 0),
  note              text not null default '',
  receipt_path      text,
  submitted_by      uuid not null references public.profiles (id) default auth.uid(),
  status            public.expense_status not null default 'submitted',
  approver_id       uuid references public.profiles (id),
  decided_at        timestamptz,
  rejection_reason  text,
  paid_by           uuid references public.profiles (id),
  paid_at           timestamptz,
  payment_ref       text,
  historical        boolean not null default false,   -- past payment entered by Finance/Admin
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint expenses_rejection_reason check (status <> 'rejected' or length(trim(coalesce(rejection_reason, ''))) > 0)
);
create index expenses_date_idx on public.expenses (expense_date);
create index expenses_dept_idx on public.expenses (department_id, expense_date);
create index expenses_submitter_idx on public.expenses (submitted_by);

create table public.settlement_periods (
  id          uuid primary key default gen_random_uuid(),
  kind        public.period_kind not null,
  start_date  date not null,
  end_date    date not null,
  closed_by   uuid references public.profiles (id) default auth.uid(),
  closed_at   timestamptz not null default now(),
  unique (kind, start_date),
  check (end_date >= start_date)
);

create table public.performance_reviews (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  reviewer_id   uuid not null references public.profiles (id) default auth.uid(),
  period_month  date not null check (extract(day from period_month) = 1),
  rating        smallint not null check (rating between 1 and 5),
  strengths     text not null default '',
  improvements  text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, period_month)
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.can_see_salaries() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.is_finance();
$$;

create or replace function public.is_salary_category(cat uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_salary from expense_categories where id = cat), false);
$$;

/** Money visibility for one department's (non-salary) records. */
create or replace function public.can_view_money(dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.is_finance() or public.is_head_of(dept);
$$;

create or replace function public.is_date_locked(d date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from settlement_periods where d between start_date and end_date);
$$;

create or replace function public.can_view_expense(eid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from expenses e
    where e.id = eid and public.is_active_user() and (
      public.can_see_salaries()
      or e.submitted_by = auth.uid()
      or (public.is_head_of(e.department_id) and not public.is_salary_category(e.category_id))));
$$;

create or replace function public.user_is_head_of(uid uuid, dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from department_members where user_id = uid and department_id = dept and is_head);
$$;

/** Who decides on an expense: the department head, or the Super Admin when the
    submitter is the head (or there is no head). Nobody decides on their own expense. */
create or replace function public.can_decide_expense(e public.expenses) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is distinct from e.submitted_by and (
    public.is_super_admin()
    or (public.is_head_of(e.department_id)
        and not public.user_is_head_of(e.submitted_by, e.department_id)
        and not public.is_salary_category(e.category_id)));
$$;


/** Receipts can be attached by the submitter before approval, or by Finance/Admin before payment. */
create or replace function public.can_attach_receipt(eid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from expenses e
    where e.id = eid and e.status <> 'paid' and not public.is_date_locked(e.expense_date) and public.is_active_user()
      and (public.can_see_salaries() or (e.submitted_by = auth.uid() and e.status in ('submitted', 'rejected'))));
$$;

-- ---------------------------------------------------------------------------
-- Expense rules (state machine, approvals, period locks)
-- ---------------------------------------------------------------------------
create or replace function public.expenses_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  trusted   boolean := public.is_trusted_context();
  money_mgr boolean := public.can_see_salaries();   -- Super Admin or Finance
begin
  if tg_op = 'DELETE' then
    if not trusted then
      if public.is_date_locked(old.expense_date) then
        raise exception 'This period is closed; its records are locked' using errcode = '42501';
      end if;
      if old.status = 'paid' then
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
      raise exception 'That date is in a closed period; ask Finance to reopen it' using errcode = '42501';
    end if;
    if new.expense_date > public.today_ist() + 31 then
      raise exception 'The date is too far in the future';
    end if;
    if public.is_salary_category(new.category_id) and not money_mgr then
      raise exception 'Only Finance can record salaries' using errcode = '42501';
    end if;
    if not money_mgr then
      new.submitted_by := auth.uid();
      if not public.is_member_of(new.department_id) then
        raise exception 'You can only submit expenses for your own department' using errcode = '42501';
      end if;
    end if;
    new.approver_id := null; new.decided_at := null; new.rejection_reason := null;
    if new.status = 'paid' then
      -- Past payment entered from records ("fast entry"): Finance or Super Admin only.
      if not money_mgr then raise exception 'Only Finance can enter past payments' using errcode = '42501'; end if;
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
  if old.status = 'paid' then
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
      if not public.is_finance() then
        raise exception 'Only Finance can mark an expense paid' using errcode = '42501';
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
    -- Content edits: the submitter while Submitted/Rejected, or Finance/Admin before payment.
    if not (money_mgr or (old.submitted_by = auth.uid() and old.status in ('submitted', 'rejected'))) then
      if (new.amount, new.expense_date, new.category_id, new.department_id, new.project_id, new.payee, new.note)
         is distinct from (old.amount, old.expense_date, old.category_id, old.department_id, old.project_id, old.payee, old.note)
         or new.receipt_path is distinct from old.receipt_path then
        raise exception 'Only the submitter can edit a claim, and only before it is approved' using errcode = '42501';
      end if;
    end if;
    if public.is_salary_category(new.category_id) and not money_mgr then
      raise exception 'Only Finance can record salaries' using errcode = '42501';
    end if;
    -- Decision fields only change through status transitions.
    new.approver_id := old.approver_id; new.decided_at := old.decided_at;
    new.paid_by := old.paid_by; new.paid_at := old.paid_at;
    if old.status = 'approved' and (new.amount, new.category_id, new.department_id) is distinct from (old.amount, old.category_id, old.department_id) then
      raise exception 'An approved expense cannot change amount, category or department' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger expenses_guard before insert or update or delete on public.expenses
  for each row execute function public.expenses_guard();

-- Budget alerts at 80% and 100% of the monthly department budget. Heads are told about
-- the non-salary share they can see; the Super Admin and Finance about the full amount.
create or replace function public.check_budget_alerts(p_dept uuid, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_budget numeric; v_all numeric; v_nonsal numeric; v_name text; lvl integer; v_head uuid;
begin
  select amount into v_budget from budgets where department_id = p_dept and project_id is null and month = p_month;
  if v_budget is null or v_budget <= 0 then return; end if;
  select coalesce(sum(e.amount), 0), coalesce(sum(e.amount) filter (where not c.is_salary), 0)
    into v_all, v_nonsal
  from expenses e join expense_categories c on c.id = e.category_id
  where e.department_id = p_dept and e.status in ('approved', 'paid')
    and e.expense_date >= p_month and e.expense_date < (p_month + interval '1 month')::date;
  select name into v_name from departments where id = p_dept;

  foreach lvl in array array[80, 100] loop
    if v_all >= v_budget * lvl / 100.0 then
      perform public.notify(p.id, 'budget_alert',
        v_name || ' budget ' || case when lvl = 100 then 'reached' else 'at 80%' end,
        to_char(p_month, 'Mon YYYY') || ': ' || round(100 * v_all / v_budget) || '% used', '/budget',
        'budget:' || p_dept || ':' || p_month || ':' || lvl || ':' || p.id)
      from profiles p
      where p.active and (p.is_super_admin or exists (select 1 from user_roles r where r.user_id = p.id and r.role = 'finance'));
    end if;
    if v_nonsal >= v_budget * lvl / 100.0 then
      select user_id into v_head from department_members where department_id = p_dept and is_head;
      if v_head is not null then
        perform public.notify(v_head, 'budget_alert',
          v_name || ' budget ' || case when lvl = 100 then 'reached' else 'at 80%' end,
          to_char(p_month, 'Mon YYYY') || ': ' || round(100 * v_nonsal / v_budget) || '% used', '/budget',
          'budget:' || p_dept || ':' || p_month || ':' || lvl || ':' || v_head);
      end if;
    end if;
  end loop;
end $$;

-- Notifications for the approval flow, plus budget checks.
create or replace function public.expenses_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_head uuid; v_link text := '/claims'; v_amt text := '₹' || to_char(new.amount, 'FM99,99,99,99,990.00');
begin
  if tg_op = 'INSERT' and new.status = 'submitted' then
    select user_id into v_head from department_members where department_id = new.department_id and is_head;
    if v_head is not null and v_head <> new.submitted_by and not public.is_salary_category(new.category_id) then
      perform public.notify(v_head, 'expense_submitted', 'Expense to approve: ' || v_amt, new.payee, '/settlements?status=submitted');
    else
      perform public.notify(p.id, 'expense_submitted', 'Expense to approve: ' || v_amt, new.payee, '/settlements?status=submitted')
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
create trigger expenses_after_write after insert or update on public.expenses
  for each row execute function public.expenses_after_write();

create or replace function public.budgets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.project_id is not null and not exists (
       select 1 from projects where id = new.project_id and department_id = new.department_id) then
    raise exception 'The project does not belong to this department';
  end if;
  new.updated_at := now();
  new.set_by := coalesce(auth.uid(), new.set_by);
  return new;
end $$;
create trigger budgets_guard before insert or update on public.budgets
  for each row execute function public.budgets_guard();

create or replace function public.reviews_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id = auth.uid() then
    raise exception 'You cannot review yourself' using errcode = '42501';
  end if;
  new.reviewer_id := coalesce(auth.uid(), new.reviewer_id);
  new.updated_at := now();
  return new;
end $$;
create trigger reviews_guard before insert or update on public.performance_reviews
  for each row execute function public.reviews_guard();

/** Reviews: the Super Admin, or a head of a department the person belongs to. */
create or replace function public.can_review(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select uid is distinct from auth.uid() and (
    public.is_super_admin()
    or exists (select 1 from department_members m where m.user_id = uid and public.is_head_of(m.department_id)));
$$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create or replace function public.close_period(p_kind public.period_kind, p_start date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_start date; v_end date; v_id uuid;
begin
  if not public.is_finance() then
    raise exception 'Only Finance can close a period' using errcode = '42501';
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

create or replace function public.reopen_period(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can reopen a closed period' using errcode = '42501';
  end if;
  delete from settlement_periods where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Activity log for money changes
-- ---------------------------------------------------------------------------
create trigger audit_expenses after insert or update or delete on public.expenses
  for each row execute function public.audit_row();
create trigger audit_budgets after insert or update or delete on public.budgets
  for each row execute function public.audit_row();
create trigger audit_expense_categories after insert or update or delete on public.expense_categories
  for each row execute function public.audit_row();
create trigger audit_settlement_periods after insert or update or delete on public.settlement_periods
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.expense_categories  enable row level security;
alter table public.budgets             enable row level security;
alter table public.expenses            enable row level security;
alter table public.settlement_periods  enable row level security;
alter table public.performance_reviews enable row level security;

revoke all on public.expense_categories, public.budgets, public.expenses, public.settlement_periods,
  public.performance_reviews from anon;
grant select, insert, update, delete on public.expense_categories, public.budgets, public.expenses,
  public.performance_reviews to authenticated;
grant select on public.settlement_periods to authenticated;   -- closed/reopened via RPCs

-- Categories: every signed-in user sees them (to file a claim); only Admin/Finance edit.
-- Non-money roles don't see the salary category (they can never use it).
create policy categories_read on public.expense_categories for select to authenticated
  using (public.is_active_user() and (not is_salary or public.can_see_salaries()));
create policy categories_insert on public.expense_categories for insert to authenticated
  with check (public.can_see_salaries());
create policy categories_update on public.expense_categories for update to authenticated
  using (public.can_see_salaries()) with check (public.can_see_salaries());
revoke delete on public.expense_categories from authenticated;   -- deactivate instead

-- Budgets: Super Admin and Finance see all, heads their own; only the Super Admin sets them.
create policy budgets_read on public.budgets for select to authenticated using (public.can_view_money(department_id));
create policy budgets_insert on public.budgets for insert to authenticated with check (public.is_super_admin());
create policy budgets_update on public.budgets for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy budgets_delete on public.budgets for delete to authenticated using (public.is_super_admin());

-- Expenses: see the comment at the top. The guard trigger enforces who may change what.
create policy expenses_read on public.expenses for select to authenticated
  using (public.is_active_user() and (
    public.can_see_salaries()
    or submitted_by = auth.uid()
    or (public.is_head_of(department_id) and not public.is_salary_category(category_id))));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.is_active_user() and (public.can_see_salaries() or public.is_member_of(department_id)));
create policy expenses_update on public.expenses for update to authenticated
  using (public.is_active_user() and (
    public.can_see_salaries()
    or submitted_by = auth.uid()
    or (public.is_head_of(department_id) and not public.is_salary_category(category_id))))
  with check (public.is_active_user() and (
    public.can_see_salaries()
    or submitted_by = auth.uid()
    or (public.is_head_of(department_id) and not public.is_salary_category(category_id))));
create policy expenses_delete on public.expenses for delete to authenticated
  using (public.can_see_salaries() or submitted_by = auth.uid());

create policy periods_read on public.settlement_periods for select to authenticated
  using (public.is_active_user());

create policy reviews_read on public.performance_reviews for select to authenticated using (public.can_review(user_id));
create policy reviews_insert on public.performance_reviews for insert to authenticated with check (public.can_review(user_id));
create policy reviews_update on public.performance_reviews for update to authenticated
  using (public.can_review(user_id)) with check (public.can_review(user_id));
create policy reviews_delete on public.performance_reviews for delete to authenticated using (public.can_review(user_id));

-- Receipts in private Storage, readable exactly like the expense they belong to.
-- Path: <expense id>/<file name>. Skipped where Storage is absent (unit tests).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('receipts', 'receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
    on conflict (id) do nothing;

    execute $p$create policy receipts_read on storage.objects for select to authenticated
      using (bucket_id = 'receipts' and public.can_view_expense(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy receipts_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'receipts' and public.can_attach_receipt(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy receipts_delete on storage.objects for delete to authenticated
      using (bucket_id = 'receipts' and public.can_attach_receipt(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- Function access
revoke execute on function
  public.can_see_salaries(), public.is_salary_category(uuid), public.can_view_money(uuid),
  public.is_date_locked(date), public.can_view_expense(uuid), public.can_attach_receipt(uuid),
  public.user_is_head_of(uuid, uuid), public.can_decide_expense(public.expenses),
  public.check_budget_alerts(uuid, date), public.can_review(uuid),
  public.close_period(public.period_kind, date), public.reopen_period(uuid)
from public, anon;
grant execute on function
  public.can_see_salaries(), public.is_salary_category(uuid), public.can_view_money(uuid),
  public.is_date_locked(date), public.can_view_expense(uuid), public.can_attach_receipt(uuid),
  public.user_is_head_of(uuid, uuid), public.can_decide_expense(public.expenses), public.can_review(uuid),
  public.close_period(public.period_kind, date), public.reopen_period(uuid)
to authenticated;
revoke execute on function public.check_budget_alerts(uuid, date) from authenticated;
