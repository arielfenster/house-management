-- FILES-004 / D25: "General files" is the absence of a group (files.group_id null), not a group row.
-- FILES-001 also seeded a "General files" row, which would show twice in the group picker and filter.
-- Seed only Manuals and Receipts from now on, and drop the seeded rows (their files, if any, become
-- group_id null via the foreign key's `on delete set null`, i.e. still "General files").

create or replace function private.seed_file_groups(hid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.file_groups (household_id, name)
  select hid, name from unnest(array['Manuals', 'Receipts']) as name
  on conflict do nothing;
$$;

revoke all on function private.seed_file_groups(uuid) from public, anon, authenticated;

delete from public.file_groups where lower(name) = 'general files';
