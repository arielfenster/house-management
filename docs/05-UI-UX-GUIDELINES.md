# 05 — UI/UX Guidelines

**Speed is the top requirement**: common actions in ≤ 2 taps, no navigation thinking, optimistic updates.

## Hebrew content (D17)
The UI is English/LTR only. User-entered text may be Hebrew: use `dir="auto"` on inputs, textareas and elements rendering user content; use a font stack with Hebrew glyphs; keep list rows tolerant of mixed-direction text (truncate with `text-start`, avoid fixed-direction icon placement inside text). Exceptions: task titles wrap up to 3 lines (FB-001); gift card rows are right-aligned next to the balance (D38).
Implementation (FOUNDATION-016): `FormField` defaults to `dir="auto"` (pass `dir="ltr"` for always-Latin values such as invite codes/links); new shared text components (textarea, list rows) must do the same. Font: system UI stack in `app/assets/css/tailwind.css` (`--font-sans`, no web font) with Hebrew fallbacks. Hebrew/mixed coverage: `e2e/hebrew.spec.ts`.

## Layout & navigation
- Mobile: fixed bottom bar, 5 items (Tasks, Files, Shopping, Gift cards, Notifications — Gift cards added in Phase 4, D29), icon + label, clear active state, `padding-bottom: env(safe-area-inset-bottom)`.
- Desktop (≥ md): compact left sidebar, same 5 items; content max-width ~ 720px for lists (not stretched).
- `/` redirects to `/tasks`. No dashboard, no sub-navigation.
- Household & account (your name (FB-007), household name — any member can rename it (FB-008), invite link/code, install the app (PWA-001, D35), log out) live in one **account sheet** (`AccountSheet`, a `ResponsiveSheet`), opened from the page header icon on mobile and the sidebar footer on desktop — not a fifth nav item.
- Page header is small (title + 1–2 actions). No oversized headings.

## Visual style
Compact list rows (min 44px touch target) inside one rounded, bordered list box (`border-foreground/20`, `shadow-xs`) with 1px dividers between rows (`border-foreground/10`) — not a card per row; rows get a muted background on hover (hover-capable devices only); form labels are block-level with 8px (`space-y-2`) above their field; one neutral palette + one accent, system UI font (Hebrew-capable, no web font), consistent type scale (sm body, xs meta). Light + dark via Tailwind tokens (shadcn theme variables). Muted style for completed items.

## Sensitive values (gift cards)
Redemption codes, PINs and gift-card attachments (barcode images) are never shown in lists or loaded with them. They appear only after an explicit **Show gift card** tap, and are cleared from memory/DOM when the sheet closes or the page is hidden. Money is shown with `Intl.NumberFormat` in the card's currency; amounts are typed with a numeric keyboard (`inputmode="decimal"`).

## Interaction patterns
- **Forms:** Drawer (bottom sheet) on mobile, Dialog on desktop — one shared `ResponsiveSheet` component. Autofocus first field; Enter submits.
- **Required fields:** a small red asterisk after the label (`required` prop on `FormField`/`FormSelect`/`FormTextarea`/`TimezoneSelect`, or `<RequiredMark />` (`app/components/RequiredMark.vue`) in a custom label/legend), plus `aria-required` on the control. Optional fields have no marker and never say "(optional)". A field that is required only sometimes (a repeating task's due date) shows the asterisk only then.
- **Creatable select** (`CreatableSelect` component): searchable list + "Add new…" row; creating shows a tiny inline input/dialog without leaving the form and **auto-selects the new value**. Used for category, room, file group. Optional fields allow "None". Implemented in TASKS-008 as an inline panel below the field (works inside bottom sheets); values are renamed/deleted from a pencil button per row; Esc closes only the panel.
- **Inline editing:** shopping items, task title where practical.
- **Feedback:** toast for success/error with undo for destructive actions (prefer undo over confirmation dialogs). Skeletons for loading (`ListSkeleton`, shaped like the page's list, pulses unless reduced motion), short helpful empty states (`EmptyState`), and a load-error state (`LoadError`: says whether you're offline, "Try again", retries by itself when back online) — PWA-003.
- **Optimistic UI** for check/uncheck, add, reorder; roll back + toast on failure.
- **Keyboard:** all controls reachable; `Esc` closes sheets; `/` or `Ctrl+K` focuses search on desktop.
- **Accessibility:** semantic elements, visible focus, labels on icon buttons, contrast ≥ WCAG AA, respects reduced motion.

## Shared components (built in Phase 0/1 as needed, not all up front)
`AppShell` (nav), `ResponsiveSheet`, `CreatableSelect`, `ListRow`, `EmptyState`, `ListSkeleton`, `LoadError`, `ConfirmUndoToast`, `SearchInput`.

## Test data
Use realistic household examples in fixtures/mockups: "Clean AC filters" (every 3 months), "Water plants" (weekly), "Prepare balcony for winter" (yearly), "Fix bathroom faucet" (one-time), shopping sections Produce/Dairy/Household, files "Dishwasher manual", "Boiler warranty receipt", gift cards "Shufersal" ₪200 (code + PIN), "IKEA" ₪350 (barcode screenshot, expires in 3 weeks), "Amazon" $50 (account-bound), "Max prepaid" (prepaid, unknown balance).
