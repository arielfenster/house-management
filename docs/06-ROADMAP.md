# 06 — Roadmap

Small vertical slices, each deployed when usable. Checkbox progress lives **only** in `docs/plans/PHASE-*.md`.

| Phase | Goal | Plan | Usable output |
|---|---|---|---|
| 0 Foundation | Secure deployed skeleton: auth, household create/join, notes table + RLS proof, nav, 4 placeholder routes, CI, deploy | PHASE-00 | Login + household on production |
| 1 Tasks | Create/complete one-time & recurring tasks, categories/rooms, history, search; shared tasks (private-task DB support, no UI) | PHASE-01 | Daily-use task list |
| 2 Shopping | Fast shared list with sections, reorder, realtime | PHASE-02 | Use in the supermarket |
| 3 Files | Upload/camera, groups, search, preview, delete | PHASE-03 | Receipts & manuals stored |
| 4 Gift Cards | Household wallet: cards by access type, encrypted codes, show at the till, record spending / update balance, auto-delete at zero, household-shared | PHASE-04 | Gift cards ready at the till |
| 5 Notifications | Push subscriptions, preferences, reminder job (hourly; every 15 min since FB-006), dedup | PHASE-05 | Reminders before due dates |
| 6 PWA & Polish | Install polish, empty/loading/error states, a11y, e2e, optional offline | PHASE-06 | Installable app |
| 7 Feedback | Requests from daily use: wrapped task titles, group by room/category, delete completed, bulk edit, finer reminders, gift cards without expiry | PHASE-07 | Fixes to what bothers us in daily use |

## Changes from the original roadmap
- Tasks tables are created in Phase 1 (not 0); Phase 0 proves RLS on `notes` and the household model.
- Order kept (Tasks → Shopping → Files → …). Shopping before Files because it has the highest everyday value and no storage complexity.
- **2026-11-28 (D32):** Gift Cards added as Phase 4, before Notifications (now Phase 5) and PWA & Polish (now Phase 6). It reuses the Files storage code while it is fresh, and Phase 6 polish then covers all five pages.
- A manifest + basic installable PWA is done in Phase 0 (cheap), full polish in Phase 6.

## Recommended removals / deferrals for v1
- Offline shopping/task sync (stay optional in Phase 6).
- "Completed" filter paging and any history analytics — plain list per task is enough.
- Multi-household switching UI (schema-ready only).
- ~~Private-task **UI**~~ — shipped in FB-015 (D44): Shared / Private choice in the form, Private section above Shared.
- Original-schedule recurrence option (completion-based only for now).
- Realtime for anything but shopping.
