# Phase 5: Notifications

Status: In Progress (2026-11-28)

## Goal
Push reminders before recurring tasks are due, working with the app closed.

## Dependencies
Phase 1 done; PWA/SW foundation from FOUNDATION-011; Q1 settled; Supabase plan supports pg_cron/pg_net.

## Deliverables
Subscription + preference storage, reminder job, push delivery, `/notifications` UI.

## Implementation
- [x] NOTIF-001: Migration — `push_subscriptions`, `reminder_log`, profile prefs columns usage, RLS (`20261128180000_notifications.sql`; writes through `save_push_subscription`, which takes an endpoint over from another account; reminder_log has no client access; tests `supabase/tests/rls/notifications.test.ts`; prod push at NOTIF-011)
- [x] NOTIF-002: Generate VAPID keys; env config; service worker push + notificationclick (opens `/tasks?task=<id>`) in `service-worker/sw.ts` (D20) (`web-push` 3.6.7 pinned; env `NUXT_PUBLIC_VAPID_PUBLIC_KEY`, `NUXT_VAPID_PRIVATE_KEY`, `NUXT_VAPID_SUBJECT`, `NUXT_CRON_SECRET`; local dev keys in `.env`; payload type `shared/push-payload.ts` (same-origin paths only); `/tasks?task=<id>` opens the task)
- [ ] NOTIF-003: Subscribe/unsubscribe composable + status detection (denied/unsupported/iOS-not-installed)
- [ ] NOTIF-004: `/notifications` page: toggle, status, defaults, test push
- [ ] NOTIF-005: Per-task reminder override field in task form
- [x] NOTIF-006: Pure eligibility function (tz/hour/offset/recipients) + unit tests (`shared/reminders.ts`: recipients, reminder date/window, messages, upcoming list; window = reminder time … end of the due date in the household timezone; 10 tests)
- [ ] NOTIF-007: `/api/cron/reminders` (secret auth, claim-then-send, cleanup of 404/410) + tests with mocked web-push
- [ ] NOTIF-008: pg_cron + pg_net hourly job with Vault-stored secret; log-table cleanup job
- [ ] NOTIF-009: Upcoming-reminders list (computed)
- [ ] NOTIF-010: Real-device verification (Android + installed iOS PWA) with app closed
- [ ] NOTIF-011: Deploy

## Acceptance Criteria
- [ ] Users can enable notifications and register devices
- [ ] Upcoming recurring tasks trigger reminders; per-task timing works
- [ ] No duplicate reminders (concurrent runs tested)
- [ ] Works with no open tab
- [ ] Failed/unsupported subscriptions handled

## Verification
Unit/integration tests, manual device checks, typecheck/lint/build, review that the cron route is the only service-role path.

## Definition of Done
Verified, checked, docs updated, deployed.
