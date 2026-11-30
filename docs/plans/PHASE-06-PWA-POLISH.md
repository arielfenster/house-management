# Phase 6: PWA and Polish

Status: In Progress

## Goal
Smooth, installable everyday mobile experience.

## Dependencies
Phases 0–5.

## Deliverables
Polished PWA, consistent states, accessibility pass, e2e coverage, optional offline.

## Implementation
- [x] PWA-001: Finalize manifest, icons (maskable), install prompt guidance, theme colours (D35)
- [x] PWA-002: Safe SW caching (app shell only; never API/Supabase responses); update flow (D36)
- [x] PWA-003: Loading skeletons, empty states, error states across the five pages
- [ ] ~~PWA-004: Accessibility review (keyboard, focus, labels, contrast) and fixes~~ — skipped (user decision, D34)
- [ ] ~~PWA-005: Mobile performance review (bundle size, LCP, list rendering)~~ — skipped (user decision, D34)
- [x] PWA-006: Critical-path Playwright suite (auth, task complete, shopping add, file upload, gift card show + spend): the existing flows tagged `@critical` — `smoke` (auth), `tasks` (quick add, complete, undo), `shopping` (rapid entry + paste), `files` (upload…), `gift-cards` (show + spend), plus `pwa` (shell-only caches) and the two offline restart-and-sync flows; `npm run test:e2e:critical` (16 tests, phone + desktop, ~1 min). The full suite still runs in CI
- [x] PWA-007: Offline shopping reads/writes with queue + conflict policy (D34, D37): opens with no signal, items only, delete wins
- [x] PWA-008: Offline task completion (D34, D37): queued completions, first change wins

## Acceptance Criteria
- [ ] App installable on Android and iOS
- [ ] Core mobile workflows smooth
- [ ] ~~No major accessibility problems~~ — not reviewed (PWA-004 skipped, D34)
- [x] Any offline feature shipped works reliably (e2e: offline restart + sync + conflicts, phone + desktop; real-phone check pending)
- [x] Critical e2e workflows pass (`npm run test:e2e:critical`, 16/16, 2026-11-30)

## Verification
Lighthouse PWA/a11y/perf runs, e2e suite, manual device checks.

## Definition of Done
Verified, checked, docs updated; optional items explicitly marked skipped (with reason) if not done.
