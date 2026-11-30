-- "On due time" reminders: remind_hours_before may be 0 (remind at the due time itself), still at most 48.
alter table public.tasks
  drop constraint tasks_remind_hours_range,
  add constraint tasks_remind_hours_range check (remind_hours_before is null or remind_hours_before between 0 and 48);
