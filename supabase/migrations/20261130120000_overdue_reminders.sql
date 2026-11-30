-- Overdue reminders (D43): while a task stays open past its due date, each recipient is reminded once a day at their
-- reminder hour until it is completed; a task with a due time first gets one an hour after that time.
-- * reminder_log gets a `kind` (upcoming / overdue) and the local day it is for (`remind_on`), so the job can send
--   one upcoming reminder per occurrence and one overdue reminder per day. Existing rows are upcoming ones.
-- * profiles.overdue_reminders_enabled: the member's switch on the Notifications page (on by default).

alter table public.reminder_log
  add column kind text not null default 'upcoming' check (kind in ('upcoming', 'overdue')),
  add column remind_on date;

update public.reminder_log set remind_on = due_date where remind_on is null;

alter table public.reminder_log
  alter column remind_on set not null,
  drop constraint reminder_log_pkey,
  add primary key (task_id, user_id, due_date, kind, remind_on);

alter table public.profiles
  add column overdue_reminders_enabled boolean not null default true;

grant update (overdue_reminders_enabled) on public.profiles to authenticated;
