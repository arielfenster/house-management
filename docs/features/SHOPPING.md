# Feature: Shopping Lists (`/shopping`)

## 1. Purpose
A notes-like shared checklist optimized for use on a phone in a supermarket.

## 2. Scope
One shared list per household (schema allows more); sections (visual headings); items; add, tick off (removes the item, D22), edit, delete, create/rename/delete/reorder sections, reorder items, move items between sections; multi-line paste; near-real-time sync.

## 3. Out of scope
Prices, quantities, inventory, product DB, barcodes, store integrations, analytics, images.

## 4. User stories
- I type "milk", Enter, "cheese", Enter — the input stays focused.
- I paste 10 lines and get 10 items.
- Another household member adds eggs at home and I see it while shopping.
- I tick items as I walk through Produce.

## 5. Main interactions
Persistent add input at top (or bottom on mobile) targeting the *current section* (selectable chip, defaults to the last used). Enter adds + keeps focus. Pasted multi-line text → one item per non-empty line. "New section" inline input. Long-press/handle drag to reorder; item menu → move to section. Ticking an item removes it (D22).

Implemented (SHOP-005): the add bar is sticky at the top on all sizes (a bottom bar fights the phone keyboard). The section chip is a native select, remembered per device (localStorage; a deleted section falls back to "No section"). Items are appended to the end of the chosen section. Pasting several lines adds them at once; list markers (`- `, `• `, `1. `, `[ ]`) are stripped. A failed single add puts the text back in the input; a failed paste shows a toast with Retry.
Sections (SHOP-006): "New section" at the top, under the add bar, opens an inline input; the new section is added at the end and becomes the add target. The pencil on a heading turns it into an inline editor (Enter saves, Esc cancels) with a delete button. Names are 1–50 characters and unique per list ignoring case (UI check, `shared/validation/shopping.ts`). Delete hides the heading at once, shows its items at the end of the top area (D24) and shows an Undo toast; the delete runs when the toast ends (or when the app is backgrounded / the page is left), as for tasks.

Ticking (D22): the check shows for ~300 ms, then the row collapses out and the item is deleted at once (so the other member sees it gone). One toast, "✓ Milk · Undo", is reused by every tick (5 s); Undo re-inserts the latest ticked item with its id, section and position (top area if its section is gone). A failed delete brings the row back with an error toast. There is no checked state and no "Clear completed"; the `checked` column is unused.

Editing items (SHOP-007): the row is one large tick target, so tapping the text does not edit; instead a light pencil at the end of each row turns it into an inline editor (Enter saves, Esc cancels, delete button). Names are cleaned like typed entry (`shoppingItemNameSchema`). Delete works like ticking (immediate delete, the same reused Undo toast, "Deleted “Milk”"). Renaming an item the other member already ticked off removes it here with a short notice.

Reordering (SHOP-008, D23): an **Arrange** button in the header switches the list to arrange mode — rows and section headings show grip handles (ticking and editing are off, the add bar is hidden, an empty "No section" area is shown as a drop target). Only the handles drag in arrange mode — touching anywhere else on a row or heading scrolls the list (FB-013). Dragging a handle reorders items within a section, moves them to another section (or the top area), or reorders sections (always below the top area). Each drop writes the moved row's position (and section), or renumbers the group when the gap is too small. Items can also be dragged any time, without arrange mode, by the whole row: on touch after a 250 ms press-and-hold (a tap still ticks, a swipe still scrolls; long-press text selection/callout is off on rows), with a mouse after a few pixels of movement; the click that ends a mouse drag does not tick the row. Nothing changes layout when a drag starts (rows must not jump under the finger); an empty top area or empty section still accepts drops right at its edge, and arrange mode shows them as labelled targets. While a drag is in progress, realtime events and refetches are held and applied when it ends (re-rendering the list mid-drag would break it). Outside arrange mode, the item editor's Section picker also moves an item to the end of another section.

Inline add (SHOP-008a): every section, and the top area when it has items, ends with a "+ Add an item" row. Tapping it turns it into an input in place; Enter adds to the end of that section and keeps focus; a multi-line paste adds every line there; Esc or leaving it empty closes it. It ignores the add bar's target section. Hidden in arrange mode and for a section that is still being saved.

Sync (SHOP-009): the page subscribes to Supabase Realtime Postgres Changes on `shopping_items` and `shopping_sections` (inserts/updates filtered by `list_id`; deletes cannot be filtered, unknown ids are ignored). Events are merged by id, so our own echoes are harmless (no version column needed). The list is refetched when the app returns to the foreground and whenever the channel (re)subscribes — changes made between the first load and the subscription, or while disconnected, produce no events for us. A refetch that overlaps one of our own writes keeps the on-screen state and runs again when the writes settle (otherwise it could return the state from before the write and undo the optimistic change). Only the first load shows the loading skeleton. Delete events of other households reach a subscriber only as a bare uuid (see the migration).

## 6. UI behavior
Section = small bold/uppercase heading with subtle separator; items = plain rows with checkbox; ticking shows check + strikethrough briefly, then the row leaves; no cards. Tap target ≥ 44px. Inline edit from the row's pencil (tapping the text ticks the item).

## 7. Data requirements
`shopping_lists`, `shopping_sections`, `shopping_items` (fractional `position`) (03).

## 8. Authorization
Household members only (04).

## 9. Concurrency & ordering
Optimistic local update, then write. Realtime events update local state; refetch on focus. Last-write-wins per row. Reordering writes only the moved row's `position` (midpoint of neighbours); positions are renormalized when gap < 1e-6. Two members ticking the same item both delete it (the second delete matches nothing). Realtime echo of own writes is ignored by id/version.

## 10. Edge cases
Deleting a section keeps its items: they move to the end of the top area ("No section"), with an undo toast [D24, replaces Q8/D16]. Items without a section go to an implicit top area. Empty/whitespace lines ignored on paste. Offline: see §13 (PWA-007; before it, an offline add showed an error and kept the text). Very long lists render without pagination (small scale).

## 11. Acceptance criteria
Rapid consecutive entry works; custom sections; ticking removes instantly (with Undo); persists after refresh; both members see the same list; concurrent edits converge predictably.

## 12. Verification
Vitest: position/rebalance logic, paste parsing, RLS. Playwright: add multiple items, tick off + undo, reorder; two-context test for sync.
Implemented (SHOP-010): `e2e/shopping.spec.ts` on the phone and desktop projects — rapid entry + paste, sections with tick/undo and section delete/undo, item rename/move/delete, two members in sync, drag reorder (desktop; SortableJS uses pointer events everywhere, D23) and a phone layout check (no sideways scroll, sticky add bar, 44 px rows). Touch drag on a real phone is part of the phase's real-phone check.

## 13. Offline (PWA-007, D37)
- **Starting offline:** the app opens with no network. The service worker answers a page it cannot load (or that takes over 4 s) with a precached, data-free app shell; the app then renders `/shopping` in the browser. Sign-in is taken from the session stored on the device, or, if it cannot be checked or refreshed without the network, from the last signed-in user remembered on the device (routing only; log out forgets it).
- **The list on the device:** after every change the list (sections and items) is saved in `localStorage` for the signed-in user and household, and shown from there when the server cannot be reached.
- **Item changes offline:** add (typed, pasted, inline), tick off and Undo, rename, delete and move/reorder items work as usual and are queued in an **outbox** on the device (`use-shopping-outbox.ts` on the generic `utils/outbox.ts`, survives closing the app). While anything is queued, newer changes queue behind it (order is kept). A line under the add bar says "Offline · N changes will sync when you’re back online", then "Syncing…".
- **Sync:** when the connection returns (also on app start, on return to the foreground, every 30 s while something waits, and when realtime reconnects) the queue is sent in order, only with a valid session for the same user. Refetches wait until it is empty, then the server's list is shown. A toast summarizes: "Synced 3 offline changes · 1 skipped (already removed from the list)".
- **Conflicts (user decision):** delete wins — a rename or move of an item someone else ticked off is skipped, and the item stays gone; adds always go through (into the top area if their section was deleted meanwhile); otherwise the last change to arrive wins. A repeated insert (sent before the connection dropped) counts as done.
- **Sections offline:** read-only — "New section", the heading pencil and Arrange are hidden; dragging items still works.
- Not covered: changes are lost if the user logs out before they sync (log out clears all offline data).
- Tests: `shared/shopping-outbox.test.ts` (outcomes, summary, storage shape); `e2e/offline-shopping.spec.ts` (offline add/tick/rename → restart with no network → sync; partner's tick wins over an offline rename).

