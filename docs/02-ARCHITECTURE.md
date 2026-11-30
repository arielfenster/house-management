# 02 — Architecture

## Overview
```text
Phone/Desktop PWA (Nuxt/Vue, SSR first paint)
   │  supabase-js (user JWT)  ──────────────►  Supabase: Postgres + RLS, Auth, Storage, Realtime
   │  fetch /api/*  ─► Nuxt server routes (Vercel) ─ user-context client ─►  Supabase
Supabase pg_cron ─ pg_net HTTP POST (secret) ─► /api/cron/reminders ─ service role + web-push ─► push services ─► Service worker
```

## Frontend vs server responsibilities
**Direct supabase-js from the browser (RLS-protected):** simple CRUD — tasks, categories/rooms, files metadata, shopping items/sections, subscriptions, profile prefs, signed URLs. Fast and no boilerplate routes.
**Nuxt server routes (`server/api/`)**, only where logic or secrets are needed:
- `POST /api/tasks/[id]/complete` — computes next due date (shared pure TS function, household timezone), calls the `complete_task` RPC (atomic: insert completion + advance/close task). Body `{ expectedDueDate }` (the due date the user saw) → 409 if the task changed meanwhile. Logic in `server/utils/complete-task.ts` (tested against the local DB); undo is the `uncomplete_task` RPC called directly from the client (no server logic needed).
- `DELETE /api/files/[id]` — remove storage object then row.
- `GET`/`PUT /api/gift-cards/[id]/secrets` — decrypt/encrypt a card's code and PIN (key server-only, D27). Reads/writes the row as the user, so RLS decides who may; `Cache-Control: no-store`. Logic in `server/utils/gift-card-secrets.ts`.
- `POST /api/gift-cards/[id]/spend` — body `{ amount }` (decimal string); calls the `spend_gift_card` RPC as the user; when the card was used up, removes its attachment object (best-effort). → `{ remaining, deleted }`.
- `DELETE /api/gift-cards/[id]` — deletes the row as the user, then its attachment object (best-effort; a failure leaves an orphan object, logged).
- `POST /api/push/test` — send a test notification to caller's devices.
- `POST /api/cron/reminders` — scheduler target (service role, secret-protected).
Rule: a route never bypasses RLS except the cron route.

## Code layout (to be created in Phase 0)
`app/` pages (`tasks.vue`, `files.vue`, `shopping.vue`, `gift-cards.vue`, `notifications.vue`, `login.vue`, `onboarding.vue`), `app/components/ui/` (shadcn), `app/components/<feature>/`, `app/composables/` (`useTasks`, `useShopping`…), `shared/` (pure logic: recurrence, validation — used by server and client), `server/api/`, `server/utils/`, `supabase/migrations/`, `supabase/tests/`, `tests/`.

## Auth & authorization
See 04-AUTHORIZATION.md. SSR session via cookies; global middleware gates routes (login → onboarding → app).

## Database
Plain SQL migrations in `supabase/migrations` (committed). Types generated with `supabase gen types` into `types/database.types.ts`; all Supabase access goes through the typed supabase-js SDK (`SupabaseClient<Database>`), including RPCs, storage and realtime. See 03.

## Storage
Files are stored in *Supabase Storage* (no separate file service). One *private* bucket (objects are not reachable by a public URL); the app displays/downloads files through short-lived *signed URLs*, requested via supabase-js under the user's JWT. Storage RLS policies allow access only when the object path starts with ⁠ <household_id>/ ⁠ of a household the user belongs to. The bucket enforces size and MIME-type limits. Metadata lives in the ⁠ files ⁠ table; see ⁠ features/FILES.md ⁠

Gift-card attachments (Phase 4) reuse the same bucket and policies (D26): object `{household_id}/{card_id}/{uuid}.{ext}`, metadata as four columns on `gift_cards` (not a `files` row, so they never show up on `/files`). Every object in the bucket belongs to either a `files` row or a `gift_cards` row — any future orphan-cleanup script must check both.

## Notification processing
pg_cron job every 15 minutes (hourly until FB-006) → `/api/cron/reminders`. For each open task with a due date (recurring or one-time, D33), per candidate recipient: compute `remind_at = due_date − (task.remind_days_before ?? profile.reminder_days_before)` at `profile.reminder_hour` in household timezone — or, for a task with a due time and `remind_hours_before` (FB-006, D42), `(due_date + due_time) − N hours`; if now ≥ remind_at and not overdue-by-more-than-grace, and no `reminder_log` row for `(task, user, due_date)` → insert log row (claim, `on conflict do nothing`) then send to all of the user's subscriptions; update status; delete subscriptions on 404/410. Overdue tasks: one more reminder per day at the reminder hour until completed (and one an hour after a due time), D43. Users without devices are skipped unclaimed. Claiming first guarantees no duplicates even with overlapping runs (a crash after claim loses one reminder rather than duplicating — acceptable). Recipients: assignee if set; else all members; private tasks: creator only. Editing a task/recurrence simply changes `due_date`/override, so the next run does the right thing.

## PWA strategy
Phase 0: manifest + icons, our own SW (`service-worker/sw.ts`, `buildSW` strategy, D20) with precache of app shell only. Never cache `/api/*` or Supabase responses in v1. Push + notification click (opens `/tasks?task=<id>`) added in Phase 5. Updates (PWA-002, D36): a new SW waits until the user taps Reload in the update toast (or all windows close); `/api/**` responses are `Cache-Control: no-store`. Offline start (PWA-007, D37): a page that cannot be loaded is answered with a precached, data-free client-only shell (`/offline-shell`); rendered pages are still never cached. Shopping keeps a copy of the list and an outbox of item changes in `localStorage`; tasks keep a copy of the open tasks and an outbox of completions (PWA-008). Gift-card secrets routes are never cached.

## Realtime (shopping only)
Subscribe to postgres_changes on `shopping_items`/`shopping_sections` filtered by `list_id`; apply events to local state; also refetch on tab focus as a safety net. Local mutations are optimistic.

## Environments
`dev` (local Supabase stack via CLI + `nuxt dev`), `prod` (hosted Supabase project + Vercel production). Optionally a preview Supabase project later. Secrets in host env vars; `.env.example` committed, `.env` ignored.
