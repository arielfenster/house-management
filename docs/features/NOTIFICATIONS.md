# Feature: Notifications (`/notifications`)

## 1. Purpose
Push reminders before tasks with a due date (recurring and one-time) become due, even when the app is closed.

## 2. Scope
Enable/disable push; register current device; subscription status; default reminder timing (days before + hour); per-task override; list of upcoming reminders; push delivery with click-through to the task. One type: `TASK_UPCOMING` (recurring and dated one-time tasks, NOTIF-012).

## 3. Out of scope
Inbox/history UI, analytics, email/SMS, rules engine, other notification types, turning reminders off for a single task.

## 4. User stories
- I enable notifications on my phone and get "Clean AC filters — due in 7 days".
- I set my default to 3 days before at 9:00 and override one task to 14 days.
- Tapping the notification opens that task.

## 5. Main interactions
Toggle "Notifications on this device" (permission prompt → subscribe → store). Status line: Enabled / Blocked in browser / Not supported / (iOS: install to home screen first). Defaults form (days before, hour). "Send test". Upcoming list: next reminders computed from tasks.

## 6. UI behavior
Single compact page, plain controls, explanatory text for blocked/unsupported states. Per-task override lives in the task form (field "Remind me" with Default / N days before).

## 7. Data requirements
`push_subscriptions`, `profiles` (defaults), `tasks.remind_days_before`, `reminder_log` (03). No scheduled-notification table.

## 8. Authorization
Users manage only their own subscriptions/preferences. `reminder_log` is service-role only. Recipients: assignee, else all members (shared); creator only (private).

## 9. Scheduling & dedup
Job every 15 minutes (hourly until FB-006) `POST /api/cron/reminders` (secret header). Per recipient/task: remind when `now ≥ (due_date − days) at reminder_hour in household tz` — or, for a task with a due time and an hour override, `now ≥ (due_date + due_time) − N hours` (FB-006, D42); skip if a log row `(task, user, due_date, kind, remind_on)` exists; a user without any device is skipped without a claim (so enabling notifications later the same day still delivers it); otherwise insert the claim row first, then send. Overdue tasks get daily overdue reminders (D43, below). 404/410 → delete subscription; other errors → status `failed`, not retried within the same occurrence unless the claim is released (v1: no retry).

## 10. Edge cases
Permission denied/unsupported browser handled gracefully; multiple devices each receive the push; due date edited after reminder sent → new occurrence key allows a new reminder; task completed before reminder time → not eligible; timezone from household; user disables master switch → skipped.

## 11. Acceptance criteria
Enable on device; reminders arrive for upcoming dated tasks (recurring and one-time) with the app closed; per-task timing respected; no duplicates; dead subscriptions cleaned; click opens task.

## 12. Verification
Vitest: eligibility function (timezone/hour/offset cases), dedup (concurrent claims), subscription cleanup with mocked `web-push`. Manual: real-device push (Android Chrome; iOS installed PWA). Playwright: settings UI states.

## Implementation notes (Phase 5, 2026-11-29)
- **Page** (`/notifications`): *This device* (on: test + turn off; off: turn on; blocked / iPhone-not-installed / unsupported explained), *When to remind me* (master switch "Remind me about tasks" = `profiles.notifications_enabled`, days before, hour; saved on change), *Upcoming reminders* (next 10 for me, tap opens the task).
- **Task form:** "Remind me" for every task with a due date (repeating, or one-time with a date; NOTIF-012): Default (the profile value) / On the due date / N days before. Hidden, and the override cleared, when a one-time task has no date.
- **Rules** (`shared/reminders.ts`): open tasks with a due date only (the job skips completed one-time tasks; quick-added tasks are undated, so never reminded); reminder date = due date − days; sent from the reminder hour on that date until the end of the due date (household timezone), once per (task, user, due date). Message: title = task, body "Due today" / "Due tomorrow" / "Due in N days"; tap opens `/tasks?task=<id>`. Icon: the app icon; the phone's status bar shows `public/notification-badge.png`, a white house on transparency (Android draws only its outline; the opaque app icon showed as a square, FB-017).
- **Job:** pg_cron at minute 0 → pg_net POST `/api/cron/reminders` (`x-cron-secret`) → `server/utils/reminders.ts` (service role): claim `reminder_log` row, then push to every device of the user; 404/410 deletes the subscription, other errors set `last_error_at` and log `failed`.
- **Env:** `NUXT_VAPID_PUBLIC_KEY` (served by `GET /api/push/public-key`), `NUXT_VAPID_PRIVATE_KEY`, `NUXT_VAPID_SUBJECT`, `NUXT_CRON_SECRET`, `SUPABASE_SECRET_KEY` (cron route); Vault `reminders_url`, `cron_secret` (08 "Reminder job").

## Hour reminders (FB-006, D42)
Tasks can have an optional **due time** (household-local, `tasks.due_time`; the form's "Time" field under the due date). With a time, "Remind me" also offers **On due time** and **1 / 2 / 3 / 6 / 12 hours before** (no 24: "1 day before" covers it; all day choices listed; no "Notifications setting" entry for now) (`tasks.remind_hours_before`, 0–48, 0 = on due time; it replaces the day-based timing for that task; null = not hour-based, so the day-based timing applies — the task's days override or each recipient's Notifications setting; null never means "no reminder"); without a time, reminders stay "N days before at the reminder hour". Messages say "Due today at 18:30" / "Due tomorrow at 09:00", and "Due now (18:30)" for on due time. The job runs every 15 minutes; a reminder counted from a due time goes out on the **last run at or before** its time — never late, up to 15 minutes early (18:30 → 18:30, 18:20 → 18:15); the reminder_log claim still sends each (task, user, due date) once. The upcoming list on /notifications shows the exact reminder time ("Today · 15:30"). The task list shows "Today 18:30" / "Tomorrow 09:00"; Overdue is still by date. Tests: `shared/reminders.test.ts` (hour rules, midnight crossing, messages), `supabase/tests/notifications/reminders.test.ts` (job with a fixed time, constraints), `e2e/notifications.spec.ts` (form → row → upcoming time).

## Overdue reminders (D43)
While an open task is past its due date, each recipient (same rule: private → creator, else assignee, else everyone) is reminded **once a day at their reminder hour until it is completed**: "Overdue: Water plants" — "Was due yesterday" / "3 days overdue". A task with a due time also gets one on the due date, an hour after that time ("Was due today at 09:00"; none if that falls after midnight — the next morning's covers it). No catch-up for days the job did not run. On by default; "Remind me every day while a task is overdue" on the Notifications page (`profiles.overdue_reminders_enabled`, disabled while all reminders are off). Logged as `reminder_log` kind `overdue`, one row per local day (`remind_on`). Tests: `shared/reminders.test.ts`, `supabase/tests/notifications/reminders.test.ts` (daily, same-day dedup, switch off), `e2e/notifications.spec.ts` (switch saved).
For now the task form has **no "Notifications setting" entry** (your request, 2026-11-30): "Remind me" lists only concrete choices and, for a task without its own timing, starts on **"On due time"** if it has a time, else **"On the due date"** (adding a time while it is still "On the due date" switches it to "On due time"; clearing the time turns an hour choice back into "On the due date"), so saving the form stores that choice on the task. Day choices go out at each recipient's "At" hour from this page. Tasks that never went through the form (quick add) keep following each recipient's "When to remind me".

