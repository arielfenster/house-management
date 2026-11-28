-- NOTIF-001: push_subscriptions and reminder_log (docs/03-DATABASE-SCHEMA.md, docs/04-AUTHORIZATION.md,
-- features/NOTIFICATIONS.md, D6). The reminder preferences already exist: profiles.reminder_days_before,
-- profiles.reminder_hour, profiles.notifications_enabled (FOUNDATION) and tasks.remind_days_before (TASKS-002).
--
-- push_subscriptions: one row per device (browser push endpoint), owned by a user. Users read and delete only their
-- own rows. Writes go through save_push_subscription (security definer) because an endpoint is unique: when another
-- account signed in on the same device earlier, its row for that endpoint is taken over (a device delivers to whoever
-- subscribed it last), which RLS alone cannot express.
-- reminder_log: one row per (task, user, due date) = duplicate prevention (D6). Written and read only by the service
-- role (the cron route); clients have no access at all.

-- ---------------------------------------------------------------------------
-- push_subscriptions
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 2000),
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 100),
  user_agent text check (length(user_agent) <= 500),
  created_at timestamptz not null default now(),
  last_error_at timestamptz
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

alter table public.push_subscriptions enable row level security;

create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

-- Registers (or refreshes) the caller's subscription for this device; takes the endpoint over from another account.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 2000
     or coalesce(length(p_p256dh), 0) not between 1 and 200
     or coalesce(length(p_auth), 0) not between 1 and 100 then
    raise exception 'invalid_subscription';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 500))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        last_error_at = null
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- reminder_log: service role only (the reminder job claims a row, then sends).
-- ---------------------------------------------------------------------------
create table public.reminder_log (
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  due_date date not null,
  sent_at timestamptz not null default now(),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'no_devices')),
  error text check (length(error) <= 1000),
  primary key (task_id, user_id, due_date)
);

-- Cleanup of old rows (NOTIF-008) and the user_id foreign key.
create index reminder_log_sent_at_idx on public.reminder_log (sent_at);
create index reminder_log_user_id_idx on public.reminder_log (user_id);

revoke all on public.reminder_log from anon, authenticated;
alter table public.reminder_log enable row level security;
-- No policies: clients can neither read nor write. The service role bypasses RLS.
