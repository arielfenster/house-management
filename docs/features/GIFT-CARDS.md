# Feature: Gift Cards (`/gift-cards`)

Status: **Implemented and deployed** (2026-11-28, Phase 4; decisions D26–D32).

## 1. Purpose
A household wallet for gift cards, vouchers and prepaid cards: everything needed to redeem a card in one place, the latest known balance, and a quick way to pull a card up at the till. It organizes cards. It does **not** process payments or keep a transaction history.

## 2. Scope
- Access types: `code` (code, optional PIN), `barcode` (a barcode/QR shown from the card's image), `account` (redeemed by signing in to the merchant site/app), `prepaid` (Visa/Mastercard-style card), `other`.
- Fields: merchant (required), custom name, access type (required), current balance (nullable = unknown), currency (required, default ILS), expiration date, redemption code, PIN, one attachment (image or PDF), website/app URL, access instructions. Stored automatically: created by, created at, last balance update.
- All cards are shared with the household (D30): no private/shared option.
- Create, edit, delete; type-adaptive form.
- Balance: record spending (subtract), update balance (replace), unknown balance. A card whose balance reaches exactly zero is deleted automatically.
- List page: per-currency totals of known balances, active card count, expiring-soon count; **search** (merchant, custom name, instructions); **status tabs** (All / Expiring soon / Expired, with counts); **filters** by access type, balance (known / unknown) and currency; sort by expiry or merchant. Same toolbar as the task list.
- Detail sheet with **Show gift card** as the primary action (reveals code/PIN, the card image/barcode, link and instructions).

## 3. Out of scope
Private cards, transaction/spending history, purchase dates or descriptions, an "original value" field, archive, "mark as used", merchant account passwords, CVVs, payments, drawing barcodes from a typed value (D31), camera barcode scanning, Gmail import, OCR/AI extraction, expiry notifications, merchant balance APIs, realtime sync, multiple attachments per card.

## 4. User stories
- I got a ₪200 Shufersal voucher by email: I add it (type Code, code + PIN).
- I got an IKEA voucher with a barcode: I add it as type Barcode with a screenshot. At the till I tap **Show gift card** and the cashier scans the image on my screen.
- I paid ₪75 with it: **Record spending** → 75 → balance ₪125.
- My partner used the last ₪125 of it yesterday; when I open the app the card is gone.
- I have a gift card I haven't checked: balance "Unknown" until I **Update balance** after checking the merchant site.

## 5. Main interactions
- **List** (`/gift-cards`): compact summary line at the top, then the **same toolbar as the task list** (`TaskToolbar` → `GiftCardToolbar`), in three rows:
  1. **Search box** (placeholder "Merchant, name, notes": it matches merchant, custom name and instructions; case-insensitive, Hebrew ok; `/` or `Ctrl+K` focuses it on desktop; Esc or × clears it) and a **Filters** button with a badge counting the active filters.
  2. **Active search and filters** as removable chips (the search term in quotes with a search icon, then each filter with its section icon) and **Clear all**, shown only when something is active, so it is always explicit what is narrowing the list.
  3. **Status tabs**, one at a time, with counts that include the search and filters: All, Expiring soon (≤ 30 days), Expired.
  The **Filters sheet** (bottom sheet on phones, dialog on desktop, like the task Filters sheet) has chip sections with "Any": **Type** (the five access types), **Balance** (Known / Unknown), **Currency** (only when cards use more than one), and **Sort by** (Expiry date / Merchant A–Z). Filtering is live; "Show N cards" closes it.
  Search, filters and tab combine (AND). The whole summary line (card count, per-currency totals, expiring-soon count) is computed from the cards currently shown, so searching "IKEA" gives e.g. "2 of 9 cards · ₪500.00 · 1 expiring soon"; tapping "expiring soon" selects that tab. Everything is kept in the URL query (`?q=ikea&type=barcode&balance=known&currency=USD&status=expiring&sort=merchant`) so it survives reload and back. "+" (header button on desktop, floating button on phones, as on `/tasks`) opens the create sheet.
- **Row tap → detail sheet** (`ResponsiveSheet`): merchant, custom name, balance + "updated 3 days ago", expiry, type. Primary button **Show gift card**; secondary buttons **Record spending**, **Update balance**; a small menu with **Edit** and **Delete**.
- **Show gift card** reveals whatever the card has: code and PIN (large monospace, copy buttons), the attachment (image shown full width on a white background so a barcode/QR in it can be scanned; PDF opened through a signed URL), the website link (new tab) and instructions. For type Barcode the image comes first. Revealed data is cleared when the sheet closes or the app goes to the background.
- **Record spending**: one amount field (numeric keyboard, currency shown), Enter submits. Partial spend: immediate, toast "₪75 spent · ₪125 left" with **Undo** (restores the previous balance if nobody changed it since). Amount equal to the balance: the button reads "Use full balance — card will be deleted"; the card is hidden at once and deleted when the 8 s undo toast ends (same pattern as file delete, FILES-008).
- **Update balance**: one amount field (empty = unknown), saves the new balance and its timestamp. Entering 0 behaves like using the full balance (delete with undo, D29).
- **Edit**: same sheet as create, pre-filled. Code and PIN show "••••" with a **Change** action; they are not loaded into the form unless revealed.
- **Delete**: hide + undo toast, request sent when the toast ends (files pattern). No confirmation dialog.

## 6. UI behavior
- Row: merchant (primary, `dir="auto"`), custom name as secondary text when set; on the end side the balance ("₪125.00" / "Unknown") and expiry ("Exp 14 Dec", "Expires in 5 days", "Expired"). Layout (FB-002, D38): both columns top-aligned (the balance is always on the first line, also without an expiry date); merchant and name/type lines right-aligned next to the balance, whatever the text direction, with a 24 px gap. Expiry tone: muted (later / none), amber (≤ 30 days), destructive (expired). No secrets and no attachment thumbnails in the list.
- Summary line (not dashboard cards): "5 cards · ₪1,240.00 · $50.00 · 2 expiring soon". Totals per currency, known balances only; never added across currencies. Tapping "expiring soon" selects that filter. Empty result: "No cards match" with **Clear filters**.
- Default sort: expiry ascending, cards without expiry last, then merchant; alternative sort: merchant A–Z (locale-aware, Hebrew ok). Expired cards stay listed, marked "Expired", until deleted manually (they sort first).
- Type picker (create/edit): a radio list, not a dropdown; each type shows an icon, its name and one line saying how the card is used (`ACCESS_TYPE_DESCRIPTIONS`): Code / PIN, "You type or read out a code (and maybe a PIN) at checkout or online."; Barcode / QR, "The cashier scans a barcode or QR code from your phone screen."; Account, "Already added to a store account or app; you use it by logging in there."; Prepaid card, "A Visa / Mastercard-style card you pay with like a credit card."; Other, "Anything else, e.g. a paper voucher or a coupon booklet."
- Form fields by access type (hidden fields are cleared on save, so a type change never leaves hidden secrets behind):

| Field | code | barcode | account | prepaid | other |
|---|---|---|---|---|---|
| Merchant, custom name, balance, currency, expiry | ✓ | ✓ | ✓ | ✓ | ✓ |
| Code (label "Card number" for prepaid, "Number under the barcode" for barcode) | ✓ | ✓ (optional) | – | ✓ | ✓ |
| PIN | ✓ | ✓ | – | ✓ | ✓ |
| Website / app URL | ✓ | ✓ | ✓ | ✓ | ✓ |
| Instructions | ✓ | ✓ | ✓ | ✓ | ✓ |
| Attachment (image / PDF) | ✓ | ✓ (shown first, hint "Photo or screenshot of the barcode") | ✓ | ✓ | ✓ |

  Only merchant, type and currency are required. Prepaid: helper text "Don't store the CVV". Account: helper text "Don't store your account password".
- Attachment field: choose file / take photo (images, PDF), shows the current attachment's name with **Replace** and **Remove**; upload progress as on `/files`.
- Money input accepts `.` or `,` as the decimal separator, at most 2 decimals; displayed with `Intl.NumberFormat` for the card's currency.
- Loading skeleton rows, short empty state ("No gift cards yet").

## 7. Data requirements
`gift_cards` table (03-DATABASE-SCHEMA.md); attachments in the existing private bucket `household-files` (D26). No history table. Amounts are `numeric(12,2)`; balances are never stored as 0 (a zero balance means the card is deleted).

## 8. Authorization
- Every household member can see and change every card of the household (D30) — the same rule as files and shopping (`private.is_member`), enforced by RLS on the table, the RPC, the server routes (which run as the user) and the existing `household-files` storage policies.
- `household_id` and `created_by` are immutable.
- Code and PIN are encrypted by the server (D27); only the server can decrypt them, and only for a member of the card's household (the route reads the row under RLS).
- Attachments: private bucket, short-lived signed URLs, created only on **Show gift card**. They are columns on `gift_cards`, not `files` rows, so they never appear on `/files`.

## 9. Validation (valibot schemas in `shared/validation/gift-cards.ts`, mirrored by DB checks)
- Merchant 1–100 chars (trimmed); custom name ≤ 100; instructions ≤ 2000; code ≤ 200; PIN ≤ 50; URL ≤ 2000 and `http(s)://` only.
- Currency: one of `GIFT_CARD_CURRENCIES` (ILS, USD, EUR, GBP); DB check `^[A-Z]{3}$`.
- Balance: empty (unknown) or > 0, ≤ 9,999,999,999.99, at most 2 decimals.
- Spend amount: > 0, at most 2 decimals, ≤ current balance; rejected when the balance is unknown.
- Attachment: images (jpeg, png, webp, heic/heif, gif) and PDF, ≤ 15 MB (bucket-enforced + client pre-check).

## 10. Edge cases
- **Concurrent spending** (both members at once): the database serializes the two updates; the second sees the new balance and either succeeds or gets `insufficient_balance` (the toast shows the current balance and the list refetches). Exactly one request deletes the card; the other gets `gift_card_not_found` ("This card was already used up").
- Stale balance on screen: every write is validated by the server against the current row; no client arithmetic is trusted.
- Undo of a partial spend restores the balance only if it is still what this spend left (conditional update); otherwise "Balance changed meanwhile".
- Spend against unknown balance: button disabled with hint "Update the balance first"; also rejected by the RPC (`balance_unknown`).
- Card deleted by the other member while its sheet is open: actions return 404 → toast + close + refetch.
- Attachment upload fails after the card row is saved: the card is kept, the form shows the error and Retry. The old attachment is removed only after the row points at the new one; a failed removal leaves an orphan object (logged, accepted).
- Deleting a card (manually or by spending to zero) removes the attachment object afterwards, best-effort.
- HEIC photos display on iOS only; other browsers get "Open" (as on `/files`). Suggest a screenshot (PNG) for barcodes.
- Encryption key missing on the server: secrets routes answer 500 `secrets_unavailable`; the rest of the feature keeps working.
- Expiry dates are household-local calendar dates; "today" uses the household timezone (`localToday`), as for tasks.
- Hebrew merchant names and instructions: `dir="auto"` everywhere.

## 11. Acceptance criteria
- A card of each access type can be created, edited and deleted; the form shows only the relevant fields.
- **Show gift card** displays the stored code/PIN, attachment (barcode image scannable from the screen), link and instructions; the list never contains them.
- Recording spending subtracts exactly (decimal-safe); spending the exact balance (or updating it to 0) deletes the card; spending more than the balance or against an unknown balance is rejected.
- Updating the balance replaces it and updates "last updated".
- Totals are per currency; expiring-soon and expired cards are marked; search (merchant, name, instructions), status tabs, type/balance/currency filters and sort work, combine, show as removable chips, and survive reload.
- Cards and their attachments are inaccessible to other households and signed-out users (table, RPC, routes, storage); the database holds no plaintext code or PIN.
- Two simultaneous spends never take the balance below zero or delete the card twice.

## 12. Verification
Vitest: RLS + storage tests (A1/A2/B1/anon), spend RPC incl. concurrency, encryption unit tests, server utils against the local DB, shared logic (money, totals, expiry, filter/sort, validation). Playwright: create → show → spend → update → spend to zero (phone + desktop), second member sees and spends a card, attachment upload/replace/view, list response has no secrets. Manual: a barcode/QR screenshot scans from a phone screen (store scanner or scanner app).

## Future (not built now; the design leaves room)
Gmail discovery and email balance extraction (would insert cards / update `current_balance` through the same validation; a nullable `source` column can be added then), OCR/AI extraction from the attachment, expiry reminders (`expires_on` is indexed; a second notification type after Phase 5), merchant balance APIs, drawing a barcode from a typed value. No abstractions are built for these.
