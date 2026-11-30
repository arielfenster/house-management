# Feature: Tasks and Routines (`/tasks`)

## 1. Purpose
Lightweight shared household tasks and recurring routines.

## 2. Scope
One-time and recurring tasks (daily/weekly/monthly/yearly/custom "every N units"); title, description, category, room, due date, assignee, per-task reminder override (setting stored here, delivery in Notifications); complete, edit, delete, search, filter, last completion, completion history; custom categories/rooms created inline.

## 3. Out of scope
Private-task UI (deferred, see below) — Subtasks, dependencies, kanban, priorities, estimates, calendar view, advanced recurrence (weekdays, nth-weekday), complex delegation.

## 4. User stories
- As a household member I tick a task with one tap.
- I create "Clean AC filters" every 3 months, and see when it's due next and when it was last done.
- I assign "Fix faucet" to another member while we both still see it.
- I create a new category from the task form without leaving it.

## 5. Main interactions
Quick add (title field + Enter creates a one-time shared task; "More" opens full sheet). Row tap → detail/edit sheet.
Implemented (TASKS-007, `TaskFormSheet`): title; One-time / Repeats toggle; "Repeat every [N] [days|weeks|months|years]"; due date (required when repeating — defaults to today; labelled "First due" when setting up a repetition and "Next due" when editing one, with a live summary such as "Due tomorrow, then every week after each completion." from `describeSchedule`) with one-tap Today / Tomorrow / In a week and "No date"; assignee ("Anyone" or a member); notes. Validation in `shared/validation/task.ts` (`taskFormSchema`). Quick add is a single field (Enter adds); the full form opens from **New task** — a floating button at the bottom right on phones (above the nav bar; undo toasts sit above it), a header button on desktop — carrying over any text typed in quick add. Edit has Delete: the row disappears with an 8-second Undo toast and the actual delete (which removes history) runs when the window ends, or at once if the app goes to the background. Category and room (TASKS-008) use `CreatableSelect`: an inline panel under the field (no nested popup inside the sheet) with a search box, "None", the household's values and "Add “…”" for new text; Enter picks an exact (case-insensitive) match or creates the value, which is selected automatically. Each value has a pencil button to rename it or delete it (two-step inline confirmation; deleting clears it from tasks, which keep everything else). Names: 1–50 characters, unique per household ignoring case ("That name already exists."). Checkbox → complete. Filters: All / Upcoming / Overdue / Completed + category, room, type chips. Search box over title/description.
Implemented (TASKS-009, `shared/task-filter.ts`; layout revised 2026-11-28): above the list, an always-visible search box (`/` or Ctrl/Cmd+K focuses it on desktop) and a labelled **Filters** button (count badge) that opens a Filters sheet with chip sections — Room, Category, Assigned to (members / Unassigned) and Type — each with "Any"; filtering is live and the sheet closes with "Show N tasks" (or "Clear all"). Active filters show as removable chips (icon + value + ×) under the search box, with "Clear all". Then the tabs All · Upcoming (dated today or later) · Overdue (dated before today) · Done, with counts for the open ones. Long titles wrap to up to 3 lines in the list, then end with … (FB-001). **Group by** (FB-003, D39): the Filters sheet starts with Group by None / Room / Category; grouped, the list shows a small uppercase heading per room or category with its count (like shopping sections), "No room" / "No category" last, and rows omit the value their heading shows; remembered per device (cookie). Search matches every word in title or notes, case-insensitive (Hebrew too). Done lists completed one-time tasks newest first ("Done today", "Done Nov 27"), loaded when first opened (latest 200); un-ticking reopens a task. Repeating tasks never appear in Done (they move to their next date); their history is in the task sheet (TASKS-010). Filter state survives navigating between pages.

## 6. UI behavior
Compact row: checkbox, title, category/room as muted text, due label ("Today", "in 3 d", "3 d overdue" in warning colour).
Implemented (TASKS-006, `shared/task-list.ts`): labels are "N d overdue" (amber), "Today", "Tomorrow", "in N d" up to 13 days, then the date ("Dec 18", with the year when it differs); screen readers get the long form ("Due in 3 days, Tuesday, December 1"). The meta line shows recurrence, assignee, category and room, each as an icon + text (repeat, person, tag, door icons; screen readers hear "Repeats: …", "Category: …"), spaced apart and wrapping to a second line on narrow screens. The due label has no repeat icon (the recurrence item has it). Ticking shows the check for 250 ms, then the row leaves (one-time) or moves to its next due date (recurring, computed optimistically with the same function as the server); an 8-second toast offers Undo. Quick-added tasks are undated, so they sort to the end. The list refreshes when the app returns to the foreground. Recurring rows show next due and a repeat icon. Detail sheet shows last completed + expandable history (date, who, late/early).
Implemented (TASKS-010, `TaskHistory` at the top of the edit sheet): "Last done Nov 21 by Dana · On time" and a "History (n)" toggle listing the latest 50 completions (date in the household timezone, who — "Former member" if they left — and "On time" / "N days late" (amber) / "N days early" against `due_date_at_completion`, via `describeCompletion`). Tasks never completed show "Not done yet.". Default sort: overdue → due soonest → undated; completed hidden from All (shown in Completed).

## 7. Data requirements
`tasks`, `task_completions`, `task_categories`, `rooms` (see 03-DATABASE-SCHEMA.md).

## 8. Authorization
Per 04: private visible only to creator; shared to household; assignment independent of visibility; private tasks self/unassigned only; visibility changeable only by creator.

## 9. Recurrence semantics (policy — decided, D10)
All dates are **local calendar dates in the household timezone** (`date`, no time-of-day). "Today" = today in that timezone.
- **Completing a recurring task** inserts a `task_completions` row (completed_at = now, `due_date_at_completion`), sets `tasks.last_completed_at = now`, and sets `due_date = addInterval(localCompletionDate, interval)`. (Anchor = completion date (decided).)
- **Early completion:** same rule; the next occurrence counts from the actual completion day.
- **Late completion:** same rule; no back-filling.
- **Missed occurrences:** never generate catch-up instances; a task simply stays overdue until completed once.
- **Month math:** add N months, clamping the day to the target month's last day (Jan 31 + 1 month = Feb 28/29). No drift memory (documented limitation).
- **Yearly:** +12 months; Feb 29 + 1 year = Feb 28 in non-leap years.
- **Weeks/days:** +7N / +N days. DST irrelevant because dates, not instants.
- **Editing recurrence/due date:** takes effect immediately; history untouched.
- **One-time completion:** `completed_at` set; "uncomplete" clears it. Undo of a recurring completion deletes the completion row, restores the previous `due_date` (from `due_date_at_completion`) and resets `last_completed_at` to the previous completion's `completed_at` (or null).
Implemented as pure functions in `shared/recurrence.ts`, exhaustively unit-tested.

## Deferred (not in v1 UI)
- **Private tasks:** a "Private" toggle in the task form so a task is visible only to its creator. The schema, RLS and tests already support it (`visibility`, private-assignment rule); only the UI is deferred. UI-created tasks are always `shared` in v1.
- Option to keep the original schedule instead of completion-based due dates.

## 10. Edge cases
Deleting a category/room clears references. Deleting a task deletes its history (confirm via undo toast). Assignee leaves household → assignment cleared. Task with no due date never appears Overdue. Concurrent completion by both members: second completion within a short window is rejected/merged (RPC checks that task's `due_date` equals the one the client saw).

## 11. Acceptance criteria
- One-time & recurring tasks can be created, edited, deleted, completed.
- Recurring completion advances due date per policy and preserves history; last completion visible.
- Custom category/room creatable inline and auto-selected.
- Shared vs private visibility and assignment rules enforced by DB.
- Filters and search work; mobile flow efficient.

## 12. Verification
Vitest: recurrence table tests (month-end, leap year, early/late, timezone "today"), RLS tests (04 matrix), RPC tests. Playwright: create → complete → verify next due; custom category flow.
Implemented (TASKS-011): `e2e/tasks.spec.ts` (quick add → complete → undo; form create → edit → delete) and `e2e/tasks-flows.spec.ts` (repeating task → next due in 7 days → history "Last done Today … On time"; inline category + room → filter, search, rename; Done tab → reopen; phone layout: no horizontal overflow with long/Hebrew titles, check targets ≥ 44 px, bottom nav at the bottom). All run on the phone and desktop projects; `e2e/support/session.ts` signs up a fresh user with a household.

## 13. Offline (PWA-008, D37)
- **Starting offline:** as for shopping (features/SHOPPING.md §13): the service worker's offline shell starts the app; the open tasks and the household timezone ("today") come from the copy saved on the device after every change.
- **Completing offline:** ticking a task works as usual (one-time tasks leave the list, repeating ones move to their next due date) and is queued on the device (`use-task-outbox.ts`), with the toast "Completed “Water plants” · will sync when you’re back online"; its Undo takes the completion back out of the queue (once sent, the toast says to reopen it from the Done tab). While anything is queued, newer completions queue behind it. A line under quick add shows "Offline · N completions will sync…", then "Syncing…".
- **Sync:** queued completions go through the usual `POST /api/tasks/:id/complete` with the due date the user saw, in order, when the connection is back (same triggers as shopping), only with a valid session of the same user. The completion is recorded when it reaches the server (its day decides a repeating task's next due date). Toast: "Synced 2 offline completions · 1 skipped (someone else updated the task first)".
- **Conflicts:** the first change wins — if someone else completed, rescheduled (409) or deleted (404) the task meanwhile, the queued completion is skipped. A 409 caused by our own earlier attempt (request delivered, response lost) is recognized from the task's latest completion (same user, same due date, not older than when it was queued, 1 h clock tolerance) and counted as done.
- **Other changes offline:** quick add, the task form, delete, reopen and the Done tab need the connection ("You’re offline. Only completing tasks works offline." / load error).
- Tests: `shared/task-outbox.test.ts`; `e2e/offline-tasks.spec.ts` (complete + undo offline → restart with no network → sync; partner completes first → skipped).

