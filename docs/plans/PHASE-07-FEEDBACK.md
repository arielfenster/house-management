# Phase 7: Feedback from daily use

Status: Not Started — open questions Q18–Q22 to answer first (docs/07-DECISIONS.md)

## Goal
Act on the requests written down while using the app (production task list, category "Application", assigned to Big Daddy, created 2026-11-28/29; titles only, no notes).

## Dependencies
Phases 1, 4, 5 (the features changed); Phase 6 deployed.

## Deliverables
Readable long task titles, a grouped task view, cleanup of completed tasks, bulk edit, finer reminder timing, and a better place for gift cards without an expiry date.

## Implementation
Ordered by size (smallest first). Each line quotes the original request.
- [ ] FB-001 — "in tasks page - use text wrap for long texts": task titles wrap (up to 3 lines, then clamp) instead of truncating to one line (`TaskRow`; today `truncate`). Keep the 44 px target and the phone-layout e2e (no sideways scroll, Hebrew). Spec: features/TASKS.md §6. Small, no questions.
- [ ] FB-002 — "Gift cards without expiration - push balance to top": today the default sort puts cards without an expiry date last (features/GIFT-CARDS.md, default sort). Needs **Q18**. Shared logic in `shared/gift-cards.ts` + tests; spec update.
- [ ] FB-003 — "Show tasks according to group/room/categody": a **Group by** choice (None / Room / Category) on the task list, rendered as small section headings like the shopping list, combined with the existing search, filters and tabs; kept in the URL like the filters. Filtering by room/category already exists (TASKS-009), so this reads as grouping. Needs **Q19** (default and where the control lives). Pure grouping helper in `shared/task-filter.ts` + tests; e2e.
- [ ] FB-004 — "Delete completed tasks": completed one-time tasks stay in the Done tab forever (latest 200 loaded). Needs **Q20**: a "Delete all completed" action on the Done tab (one Undo toast), deleting from a Done row, or automatic cleanup after N days. Deleting a task also deletes its completion history (features/TASKS.md §10).
- [ ] FB-005 — "add option of bulk edit": select several tasks (long-press on phones / checkbox column on desktop) and apply one change. Needs **Q21** (which actions: complete, delete, assignee, category, room, due date). One RPC or batched updates under RLS; optimistic with a single Undo.
- [ ] FB-006 — "Add reminders in minutes/hours, not just days": today a reminder is "N days before, at hour H" (D33, NOTIF-006), and tasks have a **date only**, no time, and the job runs hourly. "X minutes/hours before" needs a due **time** on tasks (schema + form + list labels), a finer job schedule (e.g. every 5–15 min) and new rules in `shared/reminders.ts`. Needs **Q22**. Largest item: own design pass before coding.

## Acceptance Criteria
- [ ] Each item done as decided in Q18–Q22, or explicitly dropped with the reason
- [ ] Specs (TASKS, GIFT-CARDS, NOTIFICATIONS) match the behaviour
- [ ] Tests for new shared logic; e2e for new flows; critical suite still green
- [ ] The source tasks in the production list completed after each ships

## Verification
Vitest for shared logic, Playwright for the flows (phone + desktop), `npm run test:e2e:critical`, a check on a real phone.

## Definition of Done
Verified, checked, docs updated, deployed.
