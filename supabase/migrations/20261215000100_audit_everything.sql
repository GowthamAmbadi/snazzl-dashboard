-- Activity log for every change. Until now only people, roles, departments, invitations
-- and money were recorded. Now every table people change is recorded: who did it, when,
-- and what it looked like before and after. Only the Super Admin can read the log
-- (policy audit_read), nobody can edit or delete it (append-only, written by triggers).
--
-- Secrets never enter the log: columns named as trigger arguments are replaced by
-- "(hidden)" (partner passwords, Google tokens). The log also does not copy itself, the
-- in-app notifications, or the system's own derived histories (brand_events,
-- brand_stage_history), which are rebuilt from the rows that ARE logged.

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid  text;
  b    jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  a    jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  col  text;
  src  jsonb := coalesce(a, b);
begin
  -- Hide secret columns (named in the trigger's arguments).
  if tg_nargs > 0 then
    foreach col in array tg_argv loop
      if b ? col then b := jsonb_set(b, array[col], '"(hidden)"'); end if;
      if a ? col then a := jsonb_set(a, array[col], '"(hidden)"'); end if;
    end loop;
  end if;
  -- Skip updates that changed nothing a person would care about (only timestamps).
  if tg_op = 'UPDATE' and (b - 'updated_at') = (a - 'updated_at') then
    return new;
  end if;
  rid := coalesce(src ->> 'id', src ->> 'credential_id', src ->> 'user_id', src ->> 'brand_id');
  insert into audit_log (actor_id, action, table_name, row_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, rid, b, a);
  return coalesce(new, old);
end $$;

-- Faster filtering on the Activity log page (by area and by person).
create index if not exists audit_log_table_idx on public.audit_log (table_name, created_at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor_id, created_at desc);

-- Work
create trigger audit_tasks             after insert or update or delete on public.tasks             for each row execute function public.audit_row();
create trigger audit_task_notes        after insert or update or delete on public.task_notes        for each row execute function public.audit_row();
create trigger audit_projects          after insert or update or delete on public.projects          for each row execute function public.audit_row();
create trigger audit_project_members   after insert or update or delete on public.project_members   for each row execute function public.audit_row();
-- KPIs and targets
create trigger audit_kpis              after insert or update or delete on public.kpis              for each row execute function public.audit_row();
create trigger audit_kpi_values        after insert or update or delete on public.kpi_values        for each row execute function public.audit_row();
create trigger audit_target_metrics    after insert or update or delete on public.target_metrics    for each row execute function public.audit_row();
create trigger audit_weekly_targets    after insert or update or delete on public.weekly_targets    for each row execute function public.audit_row();
create trigger audit_activity_logs     after insert or update or delete on public.activity_logs     for each row execute function public.audit_row();
-- Meetings and Google Calendar (the token stays hidden)
create trigger audit_meetings          after insert or update or delete on public.meetings          for each row execute function public.audit_row();
create trigger audit_meeting_invitees  after insert or update or delete on public.meeting_invitees  for each row execute function public.audit_row();
create trigger audit_google_connections after insert or update or delete on public.google_connections for each row execute function public.audit_row('refresh_token_enc');
-- People
create trigger audit_performance_reviews after insert or update or delete on public.performance_reviews for each row execute function public.audit_row();
create trigger audit_profile_private   after insert or update or delete on public.profile_private   for each row execute function public.audit_row();
create trigger audit_app_settings      after insert or update or delete on public.app_settings      for each row execute function public.audit_row();
-- Business Relations (passwords stay hidden; views of a password are logged too)
create trigger audit_brand_lists        after insert or update or delete on public.brand_lists        for each row execute function public.audit_row();
create trigger audit_brand_list_members after insert or update or delete on public.brand_list_members for each row execute function public.audit_row();
create trigger audit_brands             after insert or update or delete on public.brands             for each row execute function public.audit_row();
create trigger audit_onboarded_brands   after insert or update or delete on public.onboarded_brands   for each row execute function public.audit_row();
create trigger audit_partner_credentials after insert or update or delete on public.partner_credentials for each row execute function public.audit_row();
create trigger audit_partner_credential_secrets after insert or update or delete on public.partner_credential_secrets for each row execute function public.audit_row('password_enc');
create trigger audit_credential_access_log after insert on public.credential_access_log for each row execute function public.audit_row();
