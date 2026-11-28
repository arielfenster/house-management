-- FILES-002: private Storage bucket `household-files` + storage.objects policies
-- (docs/04-AUTHORIZATION.md "Storage", features/FILES.md §8–9).
--
-- Object path: `{household_id}/{file_id}/{sanitized_name}`, the same string as files.storage_path (FILES-001).
-- The bucket enforces the 15 MB limit and the MIME allow-list; the client pre-checks both (FILES-004).
-- Content is read only through short-lived signed URLs created as the user, so these policies apply.
-- Upload order: object first (this policy), then the metadata row; a failed row insert removes the object.
-- No update policy: objects are never overwritten or moved (no upsert), so a member cannot replace a file.
-- Tests: FILES-003.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'household-files',
  'household-files',
  false,
  15728640,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'image/gif',
    'application/pdf',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- The household that owns an object, or null when the path is not `{uuid}/{uuid}/{name}`.
-- Never raises (a bad first segment must not turn into a cast error), so policies just deny.
-- ---------------------------------------------------------------------------
create function private.storage_household_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
      then split_part(object_name, '/', 1)::uuid
  end;
$$;

revoke all on function private.storage_household_id(text) from public, anon;
grant execute on function private.storage_household_id(text) to authenticated;

-- ---------------------------------------------------------------------------
-- storage.objects policies: members of the household in the path, this bucket only.
-- ---------------------------------------------------------------------------
create policy household_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'household-files' and private.is_member(private.storage_household_id(name)));

create policy household_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'household-files' and private.is_member(private.storage_household_id(name)));

create policy household_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'household-files' and private.is_member(private.storage_household_id(name)));
