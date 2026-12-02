# 04 — Authorization

## Principles
1. Postgres RLS is the security boundary. Frontend filtering and Nuxt route checks are convenience only.
2. Every access path (browser Supabase client, Nuxt server routes) runs **as the user** (their JWT) so the same RLS applies. The service role is used only in the cron/reminder route and household bootstrap where RLS cannot express the operation; each such use is listed here.
3. The service role key is server-only (`runtimeConfig`, never `public`).
4. No roles/permission hierarchy: a household has equal members.

## Authentication
Supabase Auth (email + password only, email confirmation disabled, no emails sent; magic link/OAuth optional later), cookie-based SSR sessions via `@nuxtjs/supabase`. Route middleware redirects unauthenticated users to `/login`; authenticated users without a household go to `/onboarding` (create household → get invite code; or join with code). Implementation (`app/middleware/auth.global.ts`): routes on the verified JWT claims (`useSupabaseUser().sub`) and a cached membership lookup (`useMembership`); signed-out users keep the target in `/login?redirect=…` (validated by `safeRedirect` in `shared/validation/auth.ts`: same-origin paths only); route paths and page groups (`isAuthPage`, `isOnboardingPage`) live in `shared/routes.ts`, so `/join/<code>` links survive login/signup; signed-in members are sent away from `/login`, `/signup`, `/onboarding`. The middleware is UX only — RLS remains the boundary.

## Household lifecycle (needs privileged functions)
- `create_household(p_name, p_timezone)` — `security definer` RPC: validates name and IANA timezone, inserts household and membership (default categories/rooms/groups and shopping list are added by later phases at the marked seed hook), returns the household id. Callable by any authenticated user without a household.
- `join_household(p_invite_code)` — `security definer` RPC: normalizes (trim, lowercase) and validates the code, inserts membership, returns the household id (fails if user already in one). Codes are 32 hex chars of a random uuid (122 bits), so no attempt counter is kept (a failed attempt would roll back its own log row anyway).
- Both raise stable error messages the UI maps to text: `not_authenticated`, `already_in_household`, `invalid_name`, `invalid_timezone`, `invalid_invite_code`. Execute is granted to `authenticated` only.
- Clients cannot insert into `households`/`household_members` directly (no insert policies). Rows are created **only by the two RPCs above**, called from the app (`supabase.rpc(...)`) during `/onboarding`. They are `security definer`, so they bypass RLS and enforce the rules themselves (caller authenticated, not already in a household, invite code valid). Without this, any user could insert a membership row for any household. Nothing is added by hand in the Supabase dashboard except for manual repairs.

Private tasks have a UI since FB-015 (D44); the policies below are implemented and tested from Phase 1.

## Policy rules
`auth.uid()` is a Supabase SQL function returning the `id` from the caller's JWT, i.e. the primary key of `auth.users`. It is not a foreign key itself: columns such as `created_by`, `user_id`, `assigned_to` are real foreign keys to `auth.users(id)` (and `profiles.id` equals the same uuid), and a policy like `created_by = auth.uid()` just compares that column with the caller's id. No lookup in `profiles` is involved.

| Resource | Select | Insert | Update | Delete |
|---|---|---|---|---|
| households | member | RPC only | member (name/timezone) | none (v1) |
| household_members | member of same household | RPC only | none | self (leave) |
| profiles | self or co-member | trigger | self | cascade |
| tasks, notes | creator if private; member if shared | `created_by=auth.uid()` and member; assignee must be member | private: creator; shared: any member; `visibility` change: creator only | same as update |
| task_completions | can see parent task | `complete_task` RPC only (security definer, checks task visibility, D21) | none | `uncomplete_task` RPC only (latest completion; can see parent task) |
| categories/rooms/file_groups | member | member | member | member |
| files (+storage) | member | member, `uploaded_by=auth.uid()` | member (description/group) | member |
| shopping_lists | member | RPC only (`create_household`) | member (name) | none (v1) |
| shopping_sections, shopping_items | member | member | member | member |
| gift_cards (Phase 4, shared-only, D30) | member | member, `created_by=auth.uid()` | member (all but `household_id`/`created_by`; `balance_updated_at` trigger-only) | member (also via `spend_gift_card`, security invoker) |
| gift-card attachments | existing `household-files` storage policies (member of the path's household) | | | |
| push_subscriptions | own | `save_push_subscription` RPC only (security definer; takes an endpoint over from another account) | none | own |
| reminder_log | none | service role | service role | service role |

**Private rows require current membership.** A private note/task is visible to its creator only while the creator is still a member of that household (a user who leaves loses access). `household_id` and `created_by` are immutable after insert (column privileges); only the creator may change `visibility` (trigger `only_creator_can_change_visibility`).

**Assignment ≠ access.** `assigned_to` is not consulted by any select policy. Private tasks may only be unassigned or self-assigned (DB check), so an assignee can never be granted access by accident. Shared tasks visible to both members regardless of assignee.

## Storage
Private bucket `household-files`; object path `{household_id}/{file_id}/{name}`. `storage.objects` policies mirror table rules using `(storage.foldername(name))[1]::uuid` and `is_member`. Bucket enforces `file_size_limit` and `allowed_mime_types`. Access to content only through short-lived signed URLs (created as the user, so policies apply). Upload: client uploads directly to storage (policy-checked), then inserts metadata; a failed metadata insert triggers best-effort object removal. Delete: server route removes the object then the row.
Implemented in FILES-002 (`supabase/migrations/*_files_storage.sql`): bucket limit 15 MB, MIME allow-list as in features/FILES.md §9; policies on `storage.objects` for select/insert/delete use `private.storage_household_id(name)` (returns the household uuid only for a `{uuid}/{uuid}/{name}` path, else null, so malformed paths are denied rather than raising a cast error). There is **no update policy**: objects are never overwritten or moved (no upsert). FILES-008: `DELETE /api/files/:id` (`server/utils/delete-file.ts`) runs as the user: reads the row (RLS), removes the object, then deletes the row; a storage failure keeps the row (502) so the user can retry; a missing object does not block deleting the row. The client hides the row during an 8 s undo window and sends the request when it ends (or when the app is backgrounded).

## Gift cards (Phase 4)
- Household-shared only (D30): any member may read and change any card of the household — `private.is_member(household_id)`, as files. `household_id`/`created_by` not updatable.
- **Attachments** reuse the private `household-files` bucket and its policies (D26): object `{household_id}/{card_id}/{uuid}.{ext}`; signed URLs (5 min) are created only on **Show gift card**. Members can therefore read a card's object directly — the same access they have to the card itself.
- **Secrets (D27):** code and PIN are encrypted with AES-256-GCM (`node:crypto`, no dependency) by the Nuxt server; key `NUXT_GIFT_CARD_SECRET_KEY` (32 random bytes, base64) in server `runtimeConfig` only. The card id is the GCM additional data, so ciphertext copied onto another card fails to decrypt. The routes run with the user's JWT: they read/update the row under RLS, so a non-member gets 404 and the server never decrypts for them. Protects against: database dumps and off-site backups (D12), Supabase dashboard/SQL editor browsing, logs, an accidental `select *` reaching the client. Does not protect against: a compromised Vercel deployment/env, or the attachment image (which may show the code or barcode; protected by the private bucket and storage policies only). Losing the key makes stored codes unreadable: keep a copy in a password manager. Rotation: the `v1:` prefix allows a later re-encrypt script.
- Never stored: merchant account passwords, CVVs (no fields; helper text says so).
- No service role anywhere in the feature.

## Server-route guidelines
- Use `serverSupabaseClient(event)` (user context) by default. `serverSupabaseServiceRole` only in: `/api/cron/reminders` (authenticated by shared secret header `x-cron-secret`, compared in constant time; implemented NOTIF-007) and nowhere else without an entry in 07-DECISIONS.md. `POST /api/push/test` runs as the user (own subscriptions only).
- Validate all input with valibot; never trust `household_id` from the client for authorization — RLS decides.

## Required automated tests (Vitest against a local Supabase, using real JWT-scoped clients)
Users A1, A2 (household A) and B1 (household B):
1. B1 cannot read/write any A resource (tasks, notes, files metadata, storage objects, shopping, categories, memberships).
2. A1 private task/note invisible to A2; A1 shared task visible/editable by A2.
3. A2 cannot update `visibility` of A1's shared task.
4. Assigning a shared task to A2 keeps it visible to A1; assigning a private task to A2 is rejected.
5. Assigning a task to B1 (non-member) is rejected.
6. A user cannot insert a row with another user's `created_by` or another household's `household_id`.
7. `join_household` with bad code fails; user already in a household cannot join another.
8. Storage: A2 can sign a URL for A1's file; B1 cannot; unauthenticated cannot.
9. `reminder_log` and other users' `push_subscriptions` unreadable by clients.
10. Completion RPC refuses tasks the caller cannot see.
11. Gift cards: A2 can read, edit, spend and delete A1's card (table, RPC, secrets route, attachment); B1 and anon get nothing; ciphertext is not plaintext in the table; concurrent spends never overspend or double-delete.

## Offline use (PWA-007, D37)
Offline, the client routes with the stored session's user, or the last signed-in user remembered on the device when the session cannot be checked without the network. This is routing only: every read and write still needs a valid session and passes RLS; queued offline changes are sent only with a session of the same user. Data kept on the device (shopping list and open-tasks copies, queued shopping changes and task completions, user/household ids) is the member's own household data, never gift-card codes or files, and is removed on log out.
