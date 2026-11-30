-- FB-006 (D42): an optional due time on tasks, and reminders "N hours before" for tasks that have one.
-- * tasks.due_time: time of day in the household timezone (like due_date, no instant). Needs a due date.
-- * tasks.remind_hours_before: per-task reminder in hours before the due time (1–48). Needs a due time; when set it
--   replaces the day-based timing (remind_days_before / the member's default days + hour).
-- * The reminder job runs every 15 minutes instead of hourly, so an hour-based reminder (e.g. 15:30 for "18:30,
--   3 hours before") goes out at most 15 minutes late. The reminder_log claim still sends each reminder once.

alter table public.tasks
  add column due_time time,
  add column remind_hours_before smallint;

alter table public.tasks
  add constraint tasks_due_time_needs_date check (due_time is null or due_date is not null),
  add constraint tasks_remind_hours_range check (remind_hours_before is null or remind_hours_before between 1 and 48),
  add constraint tasks_remind_hours_needs_time check (remind_hours_before is null or due_time is not null);

grant insert (due_time, remind_hours_before), update (due_time, remind_hours_before) on public.tasks to authenticated;

-- Every 15 minutes (the old hourly job is replaced; unschedule is skipped where it does not exist).
do $$
begin
  perform cron.unschedule('reminders-hourly');
exception
  when others then null;
end
$$;
select cron.schedule('reminders', '*/15 * * * *', 'select private.run_reminders()');
