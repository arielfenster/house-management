# Phase 7: Feedback from daily use

Status: Done and deployed (2026-11-30) — FB-001…FB-012; real-phone check pending

## Goal

Act on the requests written down while using the app (production task list, category "Application", assigned to Big Daddy, created 2026-11-28/29; titles only, no notes).

## Dependencies

Phases 1, 4, 5 (the features changed); Phase 6 deployed.

## Deliverables

Readable long task titles, gift card rows aligned, a grouped task view, completed tasks deleted (no Done tab), multi-select edit, optional due time with hour reminders.

## Implementation

Ordered by size (smallest first). Each line quotes the original request. Ticket convention: every request gets the next FB-number here first, and its commit starts with that ID (e.g. `FB-007: …`).

- [x] FB-001 — "in tasks page - use text wrap for long texts": task titles wrap (up to 3 lines, then clamp) instead of truncating to one line (`TaskRow`; today `truncate`). Keep the 44 px target and the phone-layout e2e (no sideways scroll, Hebrew). Spec: features/TASKS.md §6. Small, no questions.
- [x] FB-002 — "Gift cards without expiration - push balance to top": a layout bug, not sorting (D38). Without an expiry date the balance is centred vertically and out of line with the other rows (seen on the שילב card); top-align the end column of `GiftCardRow` so the balance is always on the first line. Small.
- [x] FB-003 — "Show tasks according to group/room/categody": Group by None / Room / Category with section headings like the shopping list (D39); combined with search, filters and tabs; remembered per device (cookie). Grouping helper in `shared/task-filter.ts` + tests; e2e.
- [x] FB-004 — "Delete completed tasks": no Done tab; completing a one-time task deletes it (Undo toast, delete after the window); repeating tasks keep only "Last done", no history list or past completion rows (D40). Migration removes completed one-time tasks and old completion rows; RPCs/route, offline completion (D37) and specs (TASKS, NOTIFICATIONS where it reads completions) follow. Medium.
- [x] FB-005 — "add option of bulk edit": a "Multi-select / edit" button at the top turns rows into checkboxes; a bar with Complete, Delete, Assign to, Category, Room, Due date and Cancel; one Undo (D41). Medium.
- [x] FB-006 — "Add reminders in minutes/hours, not just days": optional due time on tasks; with a time, reminders "N hours before" (no minutes); without one, days before at H:00 as today (D42). Schema, form, list labels, Overdue, reminder rules and job cadence. Largest item: design pass before coding.
- [x] FB-007 — "option to change username" (requested 2026-11-30; done: "Your name" at the top of the account sheet, `AccountNameField` + `useAccount`, `e2e/account.spec.ts`): change your own display name (the name members see on assigned tasks, filters and the Notifications page) from the account sheet. `profiles.display_name` is already self-updatable (RLS + column grant); same rules as signup (trimmed, 1–max length, Hebrew ok). Small.
- [x] FB-008 — "option to change household name" (requested 2026-11-30; done: "Household name" in the account sheet, `e2e/account.spec.ts`): rename the household from the account sheet; any member may (RLS `households_update`, column grant on `name`); same rules as creating one (trimmed, 1–100). The sheet title, sidebar and invite text follow. Small.

Backfilled 2026-11-30 (requests made in chat before tickets were introduced; numbered after FB-008, in the order they were asked; already shipped — the commit is linked because it predates the ticket):

- [x] FB-009 — "can we do it every day at reminder hour until the task is completed?": daily overdue reminders at the member's reminder hour until the task is completed, plus one an hour after a due time; per-member switch on the Notifications page; also a member without a device is no longer marked as reminded, so enabling notifications later the same day still delivers it (D43). Commit `0494712`.
- [x] FB-010 — "add another option to group tasks by assignee": Group by → Assignee, "Unassigned" last, rows omit the name their heading shows (D39). Commit `38a9ce6`.
- [x] FB-011 — "in the remind me option there are 2 'on the due date' and 24 hours and 1 day before, which are the same": no duplicate of the default day choice; "24 hours before" dropped (D42). Commit `0e6810c`.
- [x] FB-012 — "create a task with due date and time and have a reminder at that time" (with: "have it say 'on due time'", "remove the 'notification setting' option for now", "initial value on due time if it has a time, else on due date"): "On due time" choice (0 hours, "Due now (18:30)"), reminders counted from a due time sent on the last 15-minute run at or before their time (never late), no "Notifications setting" entry for now, starting value by whether the task has a time (D42). Commit `63c632a` (migration `20261130130000_remind_on_due_time`).
- [x] FB-013 — "when going into arrange mode in shopping i dont know where to click to be able to scroll … everytime i touch i end up moving a section or item" (requested 2026-11-30): in arrange mode only the grip handles drag (items and section headings); touching anywhere else on a row scrolls. Hint text says so. Small.
- [x] FB-014 — "make the headers background color more prominent … between a title or a header and the items inside that group … also update the colors of the taskbar with the all upcoming and overdue buttons so they will match" (requested 2026-11-30): a `group-heading` colour token (light and dark) for the task group headings and shopping section headings (a band slightly darker than before, stronger text); the All / Upcoming / Overdue track keeps its colour. Small.
- [x] FB-015 — "how do we implement private lists?" → option 1, "Private section on the tasks page" (requested 2026-12-02; done: `TaskFormSheet`, `splitByVisibility` / `assignableIds`, `e2e/tasks-flows.spec.ts`): a Shared / Private choice in the task form ("Only you can see this task."; on new tasks, and on edit only for the task's creator); while Private, "Assigned to" offers only Anyone and you (switching clears another member, with a note); the task list shows a **Private** section (lock, count, "Only you can see these") above a **Shared** section when you have private tasks, one list as before otherwise; Group by headings sit inside each section; bulk Assign to another member keeps private tasks as they are ("N tasks kept (private)"). Replaces the deferral D15 (D44). UI only: no migration (schema, RLS, reminders and RLS tests already support `visibility`). Also: multi-select now works while grouped (grouped rows did not get the checkboxes).

Requested 2026-12-07 (production task list, category "Application"):

- [x] FB-016 — "For private tasks, there's no need to see the assigned to option. Regardless if the user wants to receive notifications" + follow-up "the private task should be auto assigned to the current user" (done: `TaskFormSheet`, `TaskRow`, `toItem` in `use-tasks`, `assignableIds`, `e2e/tasks-flows.spec.ts`): choosing Private assigns the task to you and hides "Assigned to" ("Only you can see this task. It is assigned to you."); private rows show your name as the assignee (follow-up: "the private assignee should be explicit"); bulk Assign skips private tasks; older unassigned private tasks show as yours and are saved so on the next edit. Reminders for private tasks already go to the creator, assignee or not (`reminderRecipients`). Amends D44 (D45). No migration.
- [x] FB-017 — "Fix icon in notifications bar on phone - or just black box or white box" (done: `service-worker/sw.ts`, `public/notification-badge.png` from `scripts/notification-badge.svg`): the notification badge was the opaque 64 px app icon, which Android reduces to its alpha mask — a plain square. Now a white house on a transparent background (96 px), so the status bar shows the house outline. Check on a real phone after deploy.

## Acceptance Criteria

- [x] Each item done as decided in D38–D42, or explicitly dropped with the reason
- [x] Specs (TASKS, GIFT-CARDS, NOTIFICATIONS) match the behaviour
- [x] Tests for new shared logic; e2e for new flows; critical suite still green
- [ ] The source tasks in the production list completed after each ships

## Verification

Vitest for shared logic, Playwright for the flows (phone + desktop), `npm run test:e2e:critical`, a check on a real phone.

## Definition of Done

Verified, checked, docs updated, deployed.
