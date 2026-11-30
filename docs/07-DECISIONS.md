# 07 — Decisions

Format: Decision · Context · Alternatives · Rationale · Consequences · Date. Only meaningful decisions.

## Accepted defaults (proposed by planning; overridable at review)

### D1 — `profiles` table exists, minimal
Context: need member display names and per-user notification defaults; `auth.users` is not client-readable. Alternatives: store names in `household_members`; read via admin API. Rationale: one tiny table, no duplicated auth data (no email). Consequences: trigger on signup. 2026-11-20.

### D2 — One household per user via `unique(user_id)`
Context: spec allows it initially. Alternative: allow many now. Rationale: avoids "active household" UX. Consequences: dropping constraint later is easy because all policies/rows carry `household_id`. 2026-11-20.

### D3 — Household-scoped, seeded (not system-wide) categories/rooms/groups, separate tables
Alternatives: system rows + custom rows (nullable household_id); one generic `labels` table. Rationale: uniform RLS, renaming/deleting defaults trivially allowed, no special cases. Consequences: defaults copied per household at creation. 2026-11-20.

### D4 — Recurrence stored as columns; `due_date` and `last_completed_at` stored
Alternatives: JSON/RRULE, separate schedule table, computing due date on read. Rationale: constrained simple columns; stored due date is the hot query/notification key. Revised 2026-11-23 (review): the user wants to see when a recurring task was last completed, so `tasks.last_completed_at` (nullable timestamptz) stores a single latest completion, set by `complete_task` in the same transaction. `task_completions` remains the full history (the future "all completions" view); undo resets `last_completed_at` to the previous completion's `completed_at` (or null). 2026-11-20.

### D5 — Direct supabase-js CRUD under RLS; server routes only for logic/secrets
Rationale: least code, single authorization boundary (RLS). Consequences: any new privileged route needs a decision entry. 2026-11-20.

### D6 — Reminders computed, not scheduled; dedup via `reminder_log` PK
Alternative: scheduled-notifications table populated on every task change. Rationale: fewer states to keep in sync; edits are automatically correct. 2026-11-20.

### D7 — Scheduler: Supabase pg_cron + pg_net → secured Nuxt route
Alternatives: Vercel cron (Hobby = daily only), Supabase Edge Function, external cron. Rationale: hourly precision on free/cheap tiers, same DB. Consequences: secret in Vault; log cleanup job. 2026-11-20.

### D8 — Private tasks cannot be assigned to someone else
Rationale: enforces "assignment does not grant access" at the DB level. 2026-11-20.

### D9 — Files and shopping are shared-only; `visibility` only on tasks and notes
Rationale: matches spec; YAGNI. 2026-11-20. Amended 2026-11-28: gift cards (Phase 4) are shared-only too (D30).

## Decided by you (2026-11-20 review)

### D10 — Recurring due date = completion date + interval (Q1)
Applies to early and late completion alike; no catch-up of missed occurrences. A per-task "keep original schedule" option may come later. Reflected in `features/TASKS.md`.

### D11 — Auth: email + password only, no emails sent (Q2, revised)
Supabase Auth email/password; **"Confirm email" is disabled** so signup works immediately and the app sends no email. Consequences: (a) no email-based password reset — a forgotten password is reset manually in the Supabase dashboard (acceptable for two users; a reset-by-email flow can be added later with an SMTP provider); (b) email addresses are not verified, so strangers could create accounts — see below; (c) no SMTP setup needed. Magic link and OAuth can be added later without schema changes.
**Signup restriction:** since anyone with the URL could otherwise create an account (though they could not access any household without an invite code), disable public signups after the two accounts exist (Supabase "Allow new users to sign up" off) or keep signups open but rely on RLS isolation; decide at FOUNDATION-015. Invite codes/links remain the only way into a household.
**Decided (FOUNDATION-015, 2026-11-27):** signups stay **open** in production, also after both accounts exist (user decision). Authorization relies on RLS: an account without a household (no invite code) sees no data. Risk accepted: stray empty accounts count toward free-tier quotas; remedy is deleting them in the dashboard and, if abuse happens, turning "Allow new users to sign up" off (a closed signup returns `signup_disabled`, already shown as "Sign-up is closed"). Manual password reset is a one-line SQL update in the dashboard SQL Editor (08-DEPLOYMENT.md "Auth settings").

### D12 — Supabase free tier only (Q3)
Consequences/risks: (a) free projects are paused after a period of **inactivity**, meaning no API/database requests for about a week (**verified 2026-11-28**: low activity over 7 days; restorable from the dashboard, see 08-DEPLOYMENT.md "Free-tier notes"). A paused project makes the app unavailable until you click "Restore" in the Supabase dashboard. The hourly reminder job and normal use should keep it active; mitigation: the cron job (or a small daily keep-alive query) doubles as keep-alive, and resume steps are documented in 08-DEPLOYMENT.md; FOUNDATION-014/NOTIF-008 must check actual behaviour and the pause policy, and we should know how to resume a paused project; (b) free-tier storage/database/egress quotas apply — keep the 15 MB file limit and monitor usage; (c) no automatic backups on free — schedule a periodic `pg_dump` (manual or CI) as a safety net; (d) re-check that `pg_cron`/`pg_net` and Realtime are available on the free plan at Phase 0 time.

### D13 — Vercel hosting (Q4)
Confirmed. See 08-DEPLOYMENT.md.

### D14 — Join by invite code (Q5)
After signing up, the new member enters the household's invite code (or opens a shareable link `/join/<code>` that pre-fills it; if logged out, they sign in/up first and then return to the join step). The creator simply sends the code or link by any messenger. Codes are long and random, rotatable, and the join RPC rejects users already in a household.
Implementation (FOUNDATION-009): `/join/<code>` forwards to `/onboarding?code=<code>` (Join mode, code pre-filled; members are sent to the app). The join field also accepts a whole pasted link (`parseInviteCode`, `shared/validation/household.ts`). After creating, onboarding shows the invite (copy link/code, Web Share where available) before entering the app; afterwards it lives in the account sheet (FOUNDATION-010, see 05-UI-UX-GUIDELINES.md). 2026-11-23.

### D15 — Private-task UI deferred (Q6)
The database/RLS foundation (visibility, creator ownership, private-assignment rule) is still built and tested in Phase 1, but **no "Private" toggle or private-task UI ships in v1**; all tasks created from the UI are `shared`. To add later (see `features/TASKS.md` "Deferred"). Notes keep their private/shared columns with no UI.

### D16 — Shopping section deletion removes its items, with undo toast (Q8)
Confirmed. **Superseded by D24** (2026-11-28): items are kept and moved to the top area.

### D17 — English UI; Hebrew only as user-entered content (Q9, clarified)
The interface is English/LTR only: no translations, no i18n library, no RTL layout. Users will type Hebrew into task titles/descriptions, notes, shopping items and file descriptions, so free-text content must render and edit correctly: `dir="auto"` on text inputs/textareas and on elements displaying user content (so Hebrew lines are right-aligned and punctuation/mixed text behaves), a Hebrew-capable font fallback, and Hebrew test data. Search (`ILIKE`) works on Hebrew as-is. Consequences: no `@nuxtjs/i18n`; UI strings may be written inline.

### D18 — npm instead of pnpm; Node 22 LTS pinned
The user chose **npm** as the package manager (not pnpm). Node is pinned to 22 LTS via `.nvmrc` (exact version) and `engines` in `package.json`; `.npmrc` sets `engine-strict=true`. Nuxt 4 needs Node 20+, so the machine's Node 18 was replaced using nvm. All `pnpm` commands in the docs/plans mean `npm run ...`.

### D19 — Supabase wiring conventions (FOUNDATION-003)
Supabase CLI is a pinned devDependency (`npx supabase`), local stack via `npm run db:start`. Types: `npm run db:types` writes `types/database.types.ts` (repo root, referenced as `~~/types/database.types.ts`; `~` would point at `app/` in Nuxt 4); `npm run db:types:check` fails when it is stale and runs in CI. `@nuxtjs/supabase` `types` option makes `useSupabaseClient()` and `serverSupabaseClient(event)` typed (verified: unknown tables fail typecheck in both). `h3` is a direct dependency pinned to 1.x: `@nuxtjs/supabase` imports `h3` without declaring it, and a transitive h3 2.x (from `@nuxt/eslint`) was hoisted to the top level and broke server-side session reading (`event.req.headers.get is not a function`); revisit when Nuxt moves to h3 2. Env var for the service role is `SUPABASE_SECRET_KEY` (module v2; `SUPABASE_SERVICE_KEY` is deprecated). The module's built-in redirect is **off**; our own middleware does login → onboarding → app (FOUNDATION-008). 2026-11-23.

### D20 — PWA: `@vite-pwa/nuxt` v2 works on Nuxt 4, with the `buildSW` strategy (Q7, FOUNDATION-011)
Spike result: **keep `@vite-pwa/nuxt`** (2.0.4, depends on `@nuxt/kit ^4.6.4`; the hand-written fallback is not needed). v2 is a rewrite on `unplugin-pwa`. It **rejects `injectManifest` with a TypeScript service worker** and points to the new **`buildSW`** strategy, which bundles our own `service-worker/sw.ts` (Rolldown) and injects the precache list into `self.__WB_MANIFEST`. That is what we wanted from `injectManifest`: our own SW, never overwritten, so the Phase 5 (formerly 4) push handlers go in `sw.ts`. Workbox code comes from `@vite-pwa/workbox-swkit` (direct devDependency, imported by the SW). Phase 0 SW: precache only the built shell (hashed `/_nuxt/` JS/CSS, Nuxt build manifest, icons, web manifest; 41 entries, ~670 KB), no navigation fallback (pages are SSR and need a session), no runtime caching (`/api/*` and Supabase always hit the network), `skipWaiting` + `clientsClaim` with no forced reload. The SW is built only by `nuxt build` (dev disabled). Icons are generated at build time from one source, `public/favicon.svg` (Lucide `house`, ISC), by `@vite-pwa/assets-generator` via the module's `pwaAssets` option (`pwa-assets.config.ts`); nothing generated is committed. To change the icon, replace the SVG and redeploy (installed phones: Android updates itself, iOS needs the app removed and re-added). Verified on a production build: SW registered and controlling, manifest/apple-touch-icon/theme-color in the head, sign-up → onboarding → app works with the SW active, Supabase responses not cached. Not verified: install prompt on a real phone (needs HTTPS, FOUNDATION-014). 2026-11-24.

### D21 — Task completion RPCs are `security definer`; completions are client read-only (TASKS-002)
04 originally described `complete_task` as security invoker. That would need an insert grant (and policy) on `task_completions`, letting clients write history rows without advancing the task. Instead `complete_task` and `uncomplete_task` are `security definer`, check visibility themselves with the same rule as the RLS policies (`private.task_visible`), lock the task row (`for update`) and write the completion and the task in one transaction. Clients only `select` completions; `completed_at`/`last_completed_at` are not client-writable. Both kinds of task record a completion row (one-time too: "who did it"); undo removes the latest completion only (an optional completion id guards against removing someone else's later one). Related schema choices: `tasks.created_by` is `on delete set null` (a deleted account must not delete shared tasks); categories/rooms and completions use composite foreign keys with `household_id` so references never cross households; a member leaving is unassigned from the household's tasks by trigger. 2026-11-28.

### D22 — Shopping: ticking an item deletes it (2026-11-28)
Bought items are no use on the list, so ticking removes the row and deletes it immediately (no checked state, no "Clear completed"). Immediate delete rather than delete-after-undo-window: when two members split up in a store, the other phone should see the item gone at once (realtime). Undo (one reused toast, latest item only) re-inserts the row with the same id/section/position, which the client-supplied id allows. `shopping_items.checked` is left in place, unused. Trade-off: no purchase history; add a small history table later if suggestions ("you often buy…") are wanted.

### D23 — Drag-and-drop: SortableJS behind an "Arrange" mode (SHOP-008)
Reordering items and sections (and moving items across sections) uses `sortablejs` (~15 KB gz, mature touch support; no Vue wrapper) through a small `v-sortable` directive (`app/utils/sortable.ts`). Drags start only from grip handles shown in an **Arrange** mode toggled from the page header, so in the store a tap always ticks and a swipe always scrolls. After a drop the directive puts the DOM back and the page re-keys the list box, so Vue re-renders from state (SortableJS and Vue's transition group otherwise disagree about moved nodes). Moving an item to another section is also possible without dragging, from the item editor's section picker. Since 2026-11-28 (user request) items are draggable any time by the whole row — touch after a 250 ms press-and-hold, mouse after a few pixels — while arrange mode remains for sections and shows explicit handles and empty drop targets. SortableJS runs with `forceFallback` (pointer events, not native HTML5 drag-and-drop) on every device: touch uses that path anyway, and it makes desktop behave the same and testable. Writes follow features/SHOPPING.md §9: only the moved row, or the whole group when it is renumbered. 2026-11-28.

### D24 — Shopping: deleting a section keeps its items (replaces D16)
The user asked for deleted sections to leave their items uncategorized instead of deleting them. A `before delete` trigger on `shopping_sections` moves the section's items to the end of the top area ("No section"), keeping their order, in the same transaction (so other members get the updates through Realtime); the foreign key now uses `on delete set null (section_id)` as a backstop instead of cascading. The client mirrors this during the undo window (the items show at the end of the top area) and after the delete. 2026-11-28.

### D25 — Files: "General files" is no group, not a group row (FILES-004)
docs/03 says a file with `group_id` null displays as "General files", and FILES-001 also seeded a "General files" group, so the picker and filter showed it twice. Now null *is* "General files": only Manuals and Receipts are seeded (`private.seed_file_groups`), the seeded rows were deleted (no files existed yet), and the group picker refuses a new group with that name. Deleting a group therefore sends its files to "General files" with no extra logic. Uploads go straight to the Storage REST API with `XMLHttpRequest` (supabase-js uploads with fetch, which reports no progress), with the user's JWT, so the storage policies apply as usual. Object keys use an ASCII-only sanitized name (Storage rejects non-ASCII keys); the real name is kept in `files.original_name`. 2026-11-28.

## Phase 4 — Gift Cards (planned 2026-11-28; Q10–Q17 answered by you the same day)

### D26 — Gift cards: own table; attachments in the existing `household-files` bucket
Context: the spec asks to reuse the Files infrastructure. Alternatives: (a) a `files` row per attachment; (b) a separate bucket. Rationale: cards are shared-only (D30), so the `household-files` policies (any member of the path's household) are exactly right and no storage migration is needed. Object `{household_id}/{card_id}/{uuid}.{ext}` fits the bucket's path rule. Not a `files` row: it would show up on `/files` and could be deleted there, breaking the card. Metadata is four columns on `gift_cards` (one attachment per card); the client upload (XHR with progress), MIME/size checks and signed-URL helpers are shared with Files (extracted in GIFT-007). Consequences: the bucket holds objects of two tables, so an orphan-cleanup script must check both; the bucket's broader MIME list is narrowed to images + PDF by the client for cards.

### D27 — Gift-card code and PIN encrypted by the server (AES-256-GCM) (Q10)
Context: codes and PINs are money; RLS already limits who can read them, but the database is also exposed through dumps kept off-site (D12), the Supabase dashboard and any accidental `select *`. Alternatives: RLS only; pgsodium/Vault (pgsodium is being phased out by Supabase; Vault is for a few app secrets, not per-row data); client-side encryption with a passphrase (key sharing between members — too heavy). Decision (you): encrypt on the server. `node:crypto`, no dependency; the routes still run as the user (no service role). Consequences: code/PIN are read/written only through `/api/gift-cards/:id/secrets`; the key must be backed up; attachments are protected by storage policies only (04).

### D28 — Gift-card balances: `numeric(12,2)`, never stored as zero, spending in one RPC, no history
Context: the spec forbids a transaction history and wants spend + auto-delete to be atomic. Rationale: one security-invoker RPC (`spend_gift_card`) whose update/delete statements lock and re-check the row (03), so concurrent spends by both members are safe; manual updates are plain RLS updates. Money never goes through JS floats: input parsed to minor units, totals summed as integers, the DB does the subtraction. 2 decimals for every currency. Consequences: undo of a partial spend is a conditional update; a used-up card is gone (undo only during the 8 s window before the request is sent).

### D29 — Gift-card rules decided by you (Q11, Q13, Q14, Q16, Q17)
- Q11: **Gift cards** is a 5th item in the bottom bar and sidebar.
- Q13: updating the balance to 0 means used up: the card is deleted (8 s undo).
- Q14: expired cards stay listed, marked "Expired", until deleted manually.
- Q16: "expiring soon" = within 30 days.
- Q17: currencies are a fixed list in `shared/`: ILS (default), USD, EUR, GBP; DB check `^[A-Z]{3}$` only, so the list can grow without a migration.
- Filters (your request): search over merchant, custom name and instructions; filter chips by type, status (expiring soon / expired / unknown balance) and currency; combinable, kept in the URL query. **Revised 2026-11-28 (your request):** the one-line chip row was hard to use, so the list now uses the task list's toolbar: search + Filters button (badge), active search/filters as removable chips, status tabs All / Expiring soon / Expired with counts (one at a time); type, balance (known/unknown), currency and sort live in a Filters sheet.

### D30 — Gift cards are household-shared only (Q12)
You chose shared and asked to remove the private/shared option. No `visibility` column, no creator-only trigger; RLS is `is_member`, as files and shopping (D9 extends to gift cards). Consequences: a simpler policy set, storage reuse (D26); if private cards are ever wanted, add `visibility` like tasks and move attachments to a policy that checks the card.

### D31 — Barcodes are shown from the card's image; no barcode rendering (Q15, confirmed by you 2026-11-28)
Context: the original plan stored a typed barcode value and drew it with `qrcode` + `jsbarcode`. Drawing is needed only when the barcode exists as text (a number typed in, e.g. from an email with no image). In practice a barcode voucher arrives as an image or PDF, and a screenshot shown full width on a white background scans fine. Decision proposed: no barcode-value field and no rendering library; type **Barcode** puts the attachment first, and the number printed under the barcode (if any) goes in the Code field (encrypted, copyable). Consequences: no new dependencies; a card that only has a barcode number and no image can't be scanned (the cashier types the number). Revisit if that happens often. Confirmed: for a barcode card without an image, the number is stored encrypted and the server decrypts it for members on **Show gift card**, like any code.

### D32 — Roadmap order: Gift Cards (4) → Notifications (5) → PWA & Polish (6)
User decision 2026-11-28. Plans renamed: `PHASE-04-GIFT-CARDS.md` (new), `PHASE-05-NOTIFICATIONS.md`, `PHASE-06-PWA-POLISH.md`; task IDs (`NOTIF-*`, `PWA-*`) unchanged. Gift-card expiry reminders are not part of Phase 5 (it stays one notification type); they can be added after it.

### D33 — One-time tasks with a due date are reminded too, by default
User decision 2026-11-29 (NOTIF-012). Alternatives: opt-in per task (reminder only when a timing is picked in the form). Rationale: same rule as repeating tasks, nothing to remember to switch on; quick-added tasks have no date, so they stay quiet. Consequences: the job reads open tasks (`completed_at is null`) of both kinds; no migration (`tasks.remind_days_before` and the `reminder_log` key already fit). A per-task "Don't remind me" option is not built (would need a schema change).

### D34 — Phase 6 scope: offline in, accessibility and performance reviews out
User decision 2026-11-29. PWA-004 (accessibility review) and PWA-005 (mobile performance review) are skipped; the optional offline tasks PWA-007 (shopping) and PWA-008 (task completion) are in. The baseline accessibility rules in 05-UI-UX-GUIDELINES.md still apply to new UI.

### D35 — Install guidance lives in the account sheet, not a popup (PWA-001)
The browser's `beforeinstallprompt` is caught at startup (its mini-infobar suppressed) and offered as an **Install** button in the account sheet; iPhone/iPad (no prompt) get Share → Add to Home Screen instructions; other browsers are pointed to the browser menu; the section is hidden in the installed app. Alternatives: an automatic banner/popup on first visit (interrupts the main flows; rejected for speed-first UI). Manifest gains a stable `id`, categories and Shopping/Tasks shortcuts; head gains the iOS home-screen title and status-bar meta. Icons stay as in D20 (maskable on the primary colour).

### D36 — Service worker updates wait for the user; API responses are `no-store` (PWA-002)
Replaces D20's `skipWaiting` on install. A new SW now **waits**; a persistent toast ("A new version is available · Reload", `AppUpdatePrompt`) sends `SKIP_WAITING` and reloads once it controls the page; otherwise it activates when every app window closes. The first install still takes control right away (`clientsClaim`). Update checks: on load, hourly while open (`pwa.client.periodicSyncForUpdates`) and when the app returns to the foreground (at most every 5 min). Rationale: an open page always runs one consistent version (its chunks stay precached) and nothing changes under a half-filled form. Nuxt's build manifests (`_nuxt/builds/*.json`) stay precached as the module adds them (`latest.json` revisioned by content), so Nuxt's own "new build" check agrees with the active SW. Caching is unchanged: precache of the shell only, no navigation fallback, no runtime caching; every `/api/**` response also carries `Cache-Control: no-store` (route rule). `e2e/pwa.spec.ts` checks after real use that the caches hold only shell files. Verified manually on a production build: toast shown with a waiting SW, Reload activates it and loads the new build.

### D37 — Offline shopping: app shell fallback, device copy, outbox with "delete wins" (PWA-007)
User decisions 2026-11-30: the app must **open with no signal** (not only keep working once open); **items only** offline (sections read-only); conflicts: **deletes win, otherwise last write**, with a sync summary. Design:
- **Offline shell:** `ROUTES.offlineShell` (`/offline-shell`) is a client-only route (`ssr: false`) prerendered at build time — the SPA HTML with no user data (only the public Supabase URL and publishable key of the build) — and precached. The SW answers any page navigation that fails or takes > 4 s with it (`NavigationRoute`, `/api/*` excluded); rendered pages are still never cached. Prerendering makes `@vite-pwa/nuxt` add a `**/_payload.json` glob the shell never has, so `globStrict` is off (e2e/pwa.spec.ts checks the precache contents instead).
- **Identity offline:** `useSupabaseUser` stays empty offline (getClaims needs the network). The auth middleware then uses the stored session's user, or — when the session cannot be refreshed without the network, or the 8-hour session cookie has expired — the last signed-in user + household remembered on the device, but only while the Supabase host is really unreachable (offline, retryable auth error, or a 3 s no-cors probe fails). Membership falls back to the same record on a network failure. Routing only: nothing is readable without a valid session (RLS). Log out removes all offline data (`clearOfflineData`).
- **Data:** a snapshot per user + household in `localStorage` (`app/utils/offline-store.ts`, values validated on read), used as the starting data when there is no server render and as the fallback when a load fails for lack of network.
- **Outbox:** one generic per-user queue (`app/utils/outbox.ts`, `defineOutbox`; outcomes in `shared/outbox.ts`) used by shopping items and task completions. Shopping item writes always go through `useShoppingOutbox().send` — online they run at once with the same rules; on a network failure (supabase-js `status: 0`), while offline, or while anything is queued, they are queued (`localStorage`, per user) and sent in order by a client plugin. Outcomes: done / skipped (rename/move matched no row: delete wins) / failed (dropped, counted) / network (stop, retry later); an insert hitting a deleted section is retried in the top area; a duplicate insert counts as done. Refetches keep the screen while the queue is not empty.
- **Tasks (PWA-008):** only completing works offline, queued and sent through the usual completion route with the due date seen (409/404 → skipped: first change wins); a 409 from our own delivered-but-unanswered attempt is recognized from the latest `task_completions` row and counted as done. Completion time is when it reaches the server.
Alternatives: IndexedDB / Workbox Background Sync (heavier, and Background Sync is Chromium-only); caching rendered pages (would store household data in the SW cache and serve stale pages); an offline-first sync library (rejected in 01-TECH-STACK). Consequences: unsynced changes are lost on log out; offline completions are dated when they sync.

## Phase 7 — Feedback from daily use (requests recorded 2026-11-30; Q18–Q22 answered by you the same day)

### D38 — Gift card rows: the balance always sits on the first line (Q18, FB-002)
The request was about layout, not sort order: a card without an expiry date (e.g. שילב) shows its balance vertically centred in the row, out of line with the merchant name and with the balance of every other card. Fix: the end column is top-aligned, so the balance is always on the first line, level with the merchant; the expiry line below is simply absent. Also by your choice ("for now"): merchant and name/type are right-aligned next to the balance for every card, Hebrew or English, with a wider gap (24 px) before the balance. Sort order unchanged.

### D39 — Task list grouped under section headings, like shopping (Q19, FB-003)
A "Group by" choice — None / Room / Category — shows the list under small section headings in one bordered box, the same look as shopping sections, so it is clear which group each task is in. Tasks without a room/category go under "No room" / "No category" at the end. Search, filters and the status tabs still apply inside the groups. Implemented (FB-003): "Group by" chips (None / Room / Category) at the top of the Filters sheet — not a filter, so "Clear all" and the badge ignore it; remembered on the device in a cookie (`task-group-by`, so the server renders the same grouping; task filters are app state, not URL query, unlike gift cards); groups ordered by name (locale-aware) with the "No …" group last, list order kept inside; the heading shows the name and count, and rows leave out the value their heading shows. Default: None.

### D40 — No Done tab: completing a one-time task deletes it; repeating tasks keep only "Last done" (Q20, FB-004)
Replaces the Done tab (TASKS-009) and the completion history list (TASKS-010). Completing a one-time task deletes it (with the usual Undo toast; the delete runs when the undo window ends, as for Delete). Repeating tasks move to their next due date and keep showing "Last done …" (`tasks.last_completed_at`); past completion rows are not kept or listed. Existing completed one-time tasks and old completion rows are removed by a migration. Implemented (FB-004): `complete_task` deletes a one-time task (no completion row; its reminder_log rows cascade) and, for repeating tasks, keeps the latest two completions (the older one lets Undo restore "Last done"); the migration deleted completed one-time tasks and pruned older completions. In the app, a one-time completion works like Delete: the row is hidden, "Completed …" offers Undo for 8 s, and the completion is sent when the window ends (or the app is backgrounded); offline it is queued at once (D37). A queued one-time completion that finds the task gone (404) counts as done. The Done tab, reopening, the history list and `doneLabel` are removed.

### D41 — Multi-select / edit mode on the task list (Q21, FB-005)
A "Multi-select / edit" button at the top of the list (your wording) switches the rows to checkboxes (no completing or opening while selecting); a bar shows "N selected" with Complete, Delete, Assign to, Category, Room and Due date, and Cancel. One change applies to all selected tasks, optimistic, with one Undo toast. Writes stay under RLS.

### D42 — Optional due time on tasks; reminders "N hours before" (Q22, FB-006)
Tasks get an optional **due time** (household timezone). With a time, the reminder can be set in hours ("3 hours before"); without one, reminders stay "N days before, at H:00" (D33). Minutes are not offered. Needs a schema change (`tasks.due_time`, a reminder offset in hours), form and list labels ("Thu 18:00"), Overdue from the due time when set, and the reminder rules in `shared/reminders.ts`; the hourly job is enough for whole-hour offsets when due times are on the hour, otherwise run it every 15 minutes (design pass first).

## Still open
- None.
