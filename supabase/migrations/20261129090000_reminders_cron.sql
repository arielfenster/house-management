-- NOTIF-008: the hourly reminder job (D7, docs/08-DEPLOYMENT.md "Scheduler"): pg_cron runs private.run_reminders()
-- at minute 0 of every hour, which POSTs to the app's /api/cron/reminders with the shared secret (pg_net, fire and
-- forget; the route's reminder_log claim makes repeated or overlapping runs harmless). A daily job deletes old
-- reminder_log rows and cron run history.
--
-- Nothing secret is in this file. Each environment stores two Vault secrets (docs/08 "Reminder job"):
--   reminders_url  https://<app>/api/cron/reminders
--   cron_secret    the same value as NUXT_CRON_SECRET in the app
-- Until both exist, run_reminders() does nothing (it only logs a notice), so applying this migration is safe.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function private.run_reminders()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'reminders_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_url is null or v_secret is null then
    raise notice 'run_reminders: Vault secrets reminders_url / cron_secret are not set; skipping';
    return null;
  end if;

  select net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) into v_request_id;
  return v_request_id;
end;
$$;

revoke all on function private.run_reminders() from public, anon, authenticated;

-- cron.schedule replaces a job with the same name, so re-running this is idempotent.
select cron.schedule('reminders-hourly', '0 * * * *', 'select private.run_reminders()');

select cron.schedule(
  'reminders-cleanup-daily',
  '30 3 * * *',
  $$
    delete from public.reminder_log where sent_at < now() - interval '180 days';
    delete from cron.job_run_details where end_time < now() - interval '14 days';
  $$
);
