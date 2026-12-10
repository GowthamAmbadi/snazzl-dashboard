-- Phone (push) notifications.
--   * push_subscriptions: one row per device (phone, laptop) that turned notifications on.
--     Each person sees, adds and removes only their own devices.
--   * Every in-app notification is also sent to the person's devices: when a row is added to
--     notifications, the database calls the app's /api/push endpoint (pg_net), signed with a
--     shared secret. The endpoint sends the push and removes devices that no longer exist.
--   * The endpoint address and the secret live in Supabase Vault ("push_webhook_url",
--     "push_webhook_secret"). Until both are set, nothing is sent (in-app notifications are
--     unaffected).

create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  endpoint      text not null unique check (endpoint ~ '^https://'),
  p256dh        text not null,
  auth          text not null,
  user_agent    text not null default '',
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

create policy push_read on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
create policy push_insert on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_user());
create policy push_update on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy push_delete on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

-- pg_net makes the HTTP call asynchronously (after the transaction commits), so saving a
-- task or a claim is never slowed down or blocked by push delivery.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function public.push_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
begin
  -- Only people with a device registered; nothing to do otherwise.
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  -- Without pg_net (local tests) or before setup, skip quietly.
  if to_regproc('net.http_post') is null or to_regclass('vault.decrypted_secrets') is null then return new; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_webhook_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then return new; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using v_url, jsonb_build_object('notification_id', new.id),
          jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret);
  return new;
exception when others then
  -- Push is best effort: a delivery problem must never stop the notification itself.
  return new;
end $$;

create trigger notifications_push after insert on public.notifications
  for each row execute function public.push_notification();

revoke execute on function public.push_notification() from public, anon, authenticated;
