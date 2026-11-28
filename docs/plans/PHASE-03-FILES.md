# Phase 3: Files

Status: Implemented and deployed (2026-11-28); manual phone camera test pending

## Goal
Store, organize and find household documents and photos.

## Dependencies
Phase 0 done; `CreatableSelect`/`ResponsiveSheet` from Phase 1 (or built here if Phase 1 skipped).

## Deliverables
`file_groups`, `files`, storage bucket + policies, `/files` UI.

## Implementation
- [x] FILES-001: Migration — `file_groups` (seeded), `files`; backfill groups
- [x] FILES-002: Private bucket `household-files` with size/MIME limits + storage policies
- [x] FILES-003: RLS + storage policy tests (member, other household, anon)
- [x] FILES-004: Upload flow (file picker + camera capture, description, creatable group, progress, orphan cleanup)
- [x] FILES-005: List with search (description/filename) and group filter
- [x] FILES-006: Preview via signed URL (image/PDF/download fallback)
- [x] FILES-007: Edit description/group; group rename/delete
- [x] FILES-008: Delete route (object then row) + failure handling
- [x] FILES-009: Playwright e2e + manual phone camera test (e2e done; manual camera check on a real phone still pending)
- [x] FILES-010: Deploy — three migrations applied to prod (FILES-001, FILES-002, D25 group fix); `main` auto-deploys on Vercel; live build verified (`DELETE /api/files/:id` answers 401 signed out; prod bucket private, 15 MB, 12 MIME types, 3 storage policies; RLS on `files`/`file_groups`)

## Acceptance Criteria
- [x] Receipt uploadable from a phone
- [x] Description search finds files
- [x] Custom groups work
- [x] Previews work
- [x] Unauthorized users cannot access metadata or content
- [x] Deletion removes object and metadata

## Verification
Storage/RLS tests, e2e, typecheck/lint/build, manual device test.

Status: storage/RLS tests (`supabase/tests/rls/files.test.ts`, `supabase/tests/files/delete-file.test.ts`), unit tests, e2e (phone + desktop, `e2e/files.spec.ts`), typecheck/lint/build pass. Remaining: camera capture on a real phone (iOS HEIC and Android), and an upload on production with a real account.

## Definition of Done
All verified/checked, docs updated, deployed.
