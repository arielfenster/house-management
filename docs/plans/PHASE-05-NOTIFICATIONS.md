# Phase 5: Notifications

Status: Deployed (2026-11-29); real-device check (NOTIF-010) pending

## Goal
Push reminders before tasks with a due date (recurring and one-time) are due, working with the app closed.

## Dependencies
Phase 1 done; PWA/SW foundation from FOUNDATION-011; Q1 settled; Supabase plan supports pg_cron/pg_net.

## Deliverables
Subscription + preference storage, reminder job, push delivery, `/notifications` UI.

## Implementation
- [x] NOTIF-001: Migration — `push_subscriptions`, `reminder_log`, profile prefs columns usage, RLS (`20261128180000_notifications.sql`; writes through `save_push_subscription`, which takes an endpoint over from another account; reminder_log has no client access; tests `supabase/tests/rls/notifications.test.ts`; prod push at NOTIF-011)
- [x] NOTIF-002: Generate VAPID keys; env config; service worker push + notificationclick (opens `/tasks?task=<id>`) in `service-worker/sw.ts` (D20) (`web-push` 3.6.7 pinned; env `NUXT_VAPID_PUBLIC_KEY` (server config; the browser gets it from `GET /api/push/public-key`), `NUXT_VAPID_PRIVATE_KEY`, `NUXT_VAPID_SUBJECT`, `NUXT_CRON_SECRET`; local dev keys in `.env`; payload type `shared/push-payload.ts` (same-origin paths only); `/tasks?task=<id>` opens the task)
- [x] NOTIF-003: Subscribe/unsubscribe composable + status detection (denied/unsupported/iOS-not-installed) (`usePushNotifications`; an existing subscription is re-saved on load so the signed-in user owns it)
- [x] NOTIF-004: `/notifications` page: toggle, status, defaults, test push (`POST /api/push/test` as the user, `server/utils/push.ts` + `test-push.ts`; defaults incl. the master switch, now "Remind me about tasks", saved on change)
- [x] NOTIF-005: Per-task reminder override field in task form ("Remind me" for repeating tasks: Default (…) / on the due date / N days before; cleared for one-time tasks)
- [x] NOTIF-006: Pure eligibility function (tz/hour/offset/recipients) + unit tests (`shared/reminders.ts`: recipients, reminder date/window, messages, upcoming list; window = reminder time … end of the due date in the household timezone; 10 tests)
- [x] NOTIF-007: `/api/cron/reminders` (secret auth, claim-then-send, cleanup of 404/410) + tests with mocked web-push (`server/utils/reminders.ts`; `x-cron-secret` compared in constant time; claim = insert ignoring duplicates; tests incl. two overlapping runs in `supabase/tests/notifications/reminders.test.ts`; route checked over HTTP)
- [x] NOTIF-008: pg_cron + pg_net hourly job with Vault-stored secret; log-table cleanup job (`20261129090000_reminders_cron.sql`; URL and secret from Vault `reminders_url`/`cron_secret`, no-op until set; verified locally: job POSTs with the secret header and gets 200; setup steps in 08 "Reminder job")
- [x] NOTIF-009: Upcoming-reminders list (computed) (on /notifications: the user's next 10 reminders from open repeating tasks, tap opens the task)
- [ ] NOTIF-010: Real-device verification (Android + installed iOS PWA) with app closed — in progress: subscribe + test push arrived on the user's phone (2026-11-29); still to see: a scheduled reminder with the app closed, and tapping it opening the task
- [x] NOTIF-011: Deploy (both migrations on prod; Vercel: `NUXT_VAPID_PUBLIC_KEY`, `NUXT_VAPID_PRIVATE_KEY`, `NUXT_VAPID_SUBJECT`, `NUXT_CRON_SECRET`, `SUPABASE_SECRET_KEY`; Vault `reminders_url` + `cron_secret`; verified 2026-11-29: `/api/push/public-key` serves the key, cron route rejects a wrong secret, a manual `private.run_reminders()` got 200 from the app)
- [x] NOTIF-012: Reminders for one-time tasks with a due date, on by default (D33): job reads open tasks of both kinds, "Remind me" shown whenever a due date is set, page text "tasks" instead of "repeating tasks" (unit, integration and e2e tests; no migration)

## Acceptance Criteria
- [x] Users can enable notifications and register devices
- [ ] Upcoming recurring tasks trigger reminders; per-task timing works
- [x] No duplicate reminders (concurrent runs tested)
- [ ] Works with no open tab
- [x] Failed/unsupported subscriptions handled

## Verification
Unit/integration tests, manual device checks, typecheck/lint/build, review that the cron route is the only service-role path.

## Definition of Done
Verified, checked, docs updated, deployed.
