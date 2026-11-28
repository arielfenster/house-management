# Phase 4: Gift Cards

Status: Implemented and deployed (2026-11-28); manual checks on a real phone pending (Show gift card with a real account, barcode scan)

## Goal
A household wallet for gift cards, vouchers and prepaid cards: find a card at the till, show its code/barcode, keep the latest known balance.

## Dependencies
Phases 0–3 done (household model, `ResponsiveSheet`, the `household-files` bucket and the files upload/signed-URL code to reuse).

## Deliverables
`gift_cards` table + RLS, `spend_gift_card` RPC, encrypted code/PIN (server routes), attachments in the existing `household-files` bucket, `/gift-cards` page with list, detail, create/edit, spend, update balance, delete. Spec: `features/GIFT-CARDS.md`. Schema: 03; authorization: 04; routes: 02.

## Implementation
Each task is implemented, verified and committed on its own (`GIFT-00X: …`).

- [x] GIFT-001: Migration — `gift_cards` table (checks, indexes), triggers (`updated_at`, `balance_updated_at`), column grants, RLS (`private.is_member`, shared-only); `spend_gift_card` RPC (security invoker); regenerate types. Apply to prod after local verification. Done 2026-11-28: `20261128170000_gift_cards.sql`; spend locks the row first (03); ciphertext format check on `code_secret`/`pin_secret`; smoke-tested locally (RLS, validation, concurrent spends); applied to prod (RLS on, 4 policies, RPC security invoker, no anon access).
- [x] GIFT-002: RLS, storage and RPC tests (`supabase/tests/rls/gift-cards.test.ts`, one file, 16 tests; concurrency cases run 5 rounds each): A1/A2/B1/anon isolation, spoofed `created_by`/`household_id`, immutability, `balance_updated_at` not client-writable, attachment objects under `{household}/{card id}/…` readable by A2 and not by B1/anon; spend validation (≤ 0, > 2 decimals, > balance, unknown balance, other household), exact-zero delete, **concurrent spends** on separate connections.
- [x] GIFT-003: Shared logic + tests (21 tests in `shared/gift-cards.test.ts`; also `checkAttachment`/`attachmentPathFor`) — `shared/gift-cards.ts` (types/labels, field matrix per access type, money parse/format via minor units, totals per currency, expiry tone with `localToday`, search/filter/sort incl. filter state ↔ URL query parsing) and `shared/validation/gift-cards.ts` (form, spend, balance, secrets schemas; error code → message).
- [x] GIFT-004: Secrets (env var is `NUXT_GIFT_CARD_SECRET_KEY` → `runtimeConfig.giftCardSecretKey`, read at runtime, never in the build; tests `supabase/tests/gift-cards/secrets.test.ts`) — `server/utils/gift-card-secrets.ts` (AES-256-GCM with `node:crypto`, card id as AAD, versioned format) + `GET`/`PUT /api/gift-cards/:id/secrets` (as the user, `Cache-Control: no-store`); `NUXT_GIFT_CARD_SECRET_KEY` in `runtimeConfig` (server only), `.env.example`, CI test key, bundle secret check extended; unit + route tests.
- [x] GIFT-005: `POST /api/gift-cards/:id/spend` and `DELETE /api/gift-cards/:id` (both in `server/utils/spend-gift-card.ts`; routes `[id]/spend.post.ts`, `[id]/index.delete.ts`; tests `supabase/tests/gift-cards/spend-delete.test.ts`): call the RPC / delete the row as the user, then remove the attachment object best-effort; stable error codes; tests against the local DB. Add both to `API_ROUTES`.
- [x] GIFT-006: `/gift-cards` page (checked at 375 px with demo data: summary follows filters, URL state survives reload; demo seed cards added early) — `ROUTES.giftCards`, 5th nav item in `AppShell` (bottom bar + sidebar; check 375 px), `useGiftCards` composable (explicit column list, never secrets), summary line, search (merchant, name, instructions), filter chips (type; status: expiring soon / expired / unknown balance; currency when > 1), combined filters kept in the URL query, Clear, sort toggle, skeleton + empty state, refetch on focus.
- [x] GIFT-007: Create/edit sheet (`GiftCardFormSheet`, `GiftCardAttachmentField`; upload helper now `useStorageUpload`, signed URLs via `useFileUrl().signPath`; create verified in the browser: ciphertext at rest, attachment under the card's path) — type-adaptive fields (clear hidden ones on save), currency select, money input, code/PIN saved through the GIFT-004 route, attachment pick/camera/replace/remove with progress. Extract the XHR upload and signed-URL helpers from `use-files.ts`/`use-file-urls.ts` so both features share them (no behavior change for files).
- [x] GIFT-008: Detail sheet (`GiftCardDetailSheet`; verified in the browser: code/PIN decrypted on Show, image via signed URL, hidden on close/background, `?card=` deep link) + **Show gift card** — code/PIN fetched on demand with copy buttons, attachment via signed URL (image full width on white, PDF open), link + instructions; clear revealed data on close / `visibilitychange`. Deep link `?card=<id>` opens the sheet.
- [x] GIFT-009: Balance + delete actions (`GiftCardAmountSheet` + `useGiftCards`; verified: partial spend + undo, overspend message, full spend hidden → undo / deleted after 8 s, balance → unknown, edit code via Change, delete removes row and image object) — Record spending (partial: immediate + conditional Undo; full: hide, 8 s undo, then request), Update balance (direct update under RLS; 0 → delete flow), Delete with undo; error toasts for `insufficient_balance`, `balance_unknown`, `gift_card_not_found`.
- [x] GIFT-010: Playwright e2e (passes on phone + desktop against a production build; full suite 32 passed / 4 project-skips; demo cards were added in GIFT-006) (phone + desktop, `e2e/gift-cards.spec.ts`): create each type, show, spend, update, spend to zero, second member sees and spends a card, attachment upload/replace/view, list response contains no secrets; demo seed cards (`scripts/seed-demo.ts`).
- [x] GIFT-011: Deploy (migration applied in GIFT-001; `NUXT_GIFT_CARD_SECRET_KEY` set in Vercel Production by the user; pushed to `main`, live in ~60 s; all four routes answer 401 `not_authenticated` signed out, secrets route `Cache-Control: no-store`; still to do by hand: add/show a card with a real account and scan a barcode screenshot at a till) — migration pushed to prod, `NUXT_GIFT_CARD_SECRET_KEY` set in Vercel (and saved in a password manager), live verification (routes 401 signed out, RLS on `gift_cards`), docs updated; manual check that a barcode screenshot scans from a phone screen.

## Acceptance Criteria
- [x] All five access types can be created, edited and deleted; form shows only relevant fields
- [x] Show gift card reveals code/PIN, attachment (scannable barcode image), link and instructions; the list never loads them
- [x] Spending subtracts exactly; exact balance (or update to 0) deletes the card; overspend and unknown balance rejected
- [x] Update balance replaces it and updates the timestamp
- [x] Totals per currency, expiring-soon/expired marking, search, filter, sort work
- [x] Cards and attachments are inaccessible to other households and signed-out users
- [x] No plaintext code/PIN in the database
- [x] Concurrent spends are correct (tested)

## Verification
RLS/storage/RPC/concurrency tests, unit tests, server-util tests, e2e, typecheck/lint/build, bundle secret check, authorization review (no service role; every route runs as the user), manual barcode scan from a phone.

## Definition of Done
All verified/checked, docs match the implementation, deployed.
