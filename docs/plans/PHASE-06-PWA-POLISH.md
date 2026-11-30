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
- [ ] PWA-006: Critical-path Playwright suite (auth, task complete, shopping add, file upload, gift card show + spend)
- [x] PWA-007: Offline shopping reads/writes with queue + conflict policy (D34, D37): opens with no signal, items only, delete wins
- [x] PWA-008: Offline task completion (D34, D37): queued completions, first change wins

## Acceptance Criteria
- [ ] App installable on Android and iOS
- [ ] Core mobile workflows smooth
- [ ] ~~No major accessibility problems~~ — not reviewed (PWA-004 skipped, D34)
- [ ] Any offline feature shipped works reliably
- [ ] Critical e2e workflows pass

## Verification
Lighthouse PWA/a11y/perf runs, e2e suite, manual device checks.

## Definition of Done
Verified, checked, docs updated; optional items explicitly marked skipped (with reason) if not done.
