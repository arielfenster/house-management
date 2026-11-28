-- FILES-001: file_groups and files (docs/03-DATABASE-SCHEMA.md, features/FILES.md, D9).
--
-- file_groups has the same shape as task_categories/rooms: household-scoped, no system rows; the defaults
-- (Manuals, Receipts, General files) are copied in by create_household and backfilled here.
-- files are household-shared only (D9). group_id null displays as "General files"; deleting a group sets its
-- files' group_id to null, so a group delete never loses files.
-- storage_path is `{household_id}/{id}/{sanitized_name}` (the storage policies in FILES-002 rely on the first
-- segment); a check keeps it consistent with the row. Clients supply `id` on insert because the object is
-- uploaded under that id before the metadata row exists (FILES-004).
-- RLS: any member; insert also requires uploaded_by = auth.uid() (docs/04-AUTHORIZATION.md). Tests: FILES-003.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.file_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 50),
  created_at timestamptz not null default now(),
  -- Target of the composite foreign key from files (a file can only use its own household's groups).
  unique (id, household_id)
);

-- Names are unique per household, ignoring case.
create unique index file_groups_household_name_key on public.file_groups (household_id, lower(name));

create table public.files (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- set null: shared files survive a deleted account.
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  group_id uuid,
  storage_path text not null unique,
  original_name text not null check (length(btrim(original_name)) between 1 and 255),
  description text not null default '' check (length(description) <= 500),
  mime_type text not null check (length(mime_type) between 1 and 255),
  -- 15 MB, same limit as the bucket (FILES-002).
  size_bytes bigint not null check (size_bytes between 0 and 15728640),
  created_at timestamptz not null default now(),
  foreign key (group_id, household_id)
    references public.file_groups (id, household_id) on delete set null (group_id),
  -- One object per row, under the row's own household and id; the last segment is a single file name.
  constraint files_storage_path_check check (storage_path ~ ('^' || household_id::text || '/' || id::text || '/[^/]+$'))
);

-- Browse order (newest first) per household; the lookup behind the group foreign key's set null.
create index files_household_created_idx on public.files (household_id, created_at desc);
create index files_group_id_idx on public.files (group_id);
create index files_uploaded_by_idx on public.files (uploaded_by);

-- ---------------------------------------------------------------------------
-- Default groups. Called by create_household and by the backfill below.
-- ---------------------------------------------------------------------------
create function private.seed_file_groups(hid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.file_groups (household_id, name)
  select hid, name from unnest(array['Manuals', 'Receipts', 'General files']) as name
  on conflict do nothing;
$$;

revoke all on function private.seed_file_groups(uuid) from public, anon, authenticated;

-- Backfill households created before this migration (only those that have no groups yet).
select private.seed_file_groups(h.id)
from public.households h
where not exists (select 1 from public.file_groups g where g.household_id = h.id);

-- create_household: same as SHOP-001 plus the file groups.
create or replace function public.create_household(p_name text, p_timezone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_tz text := btrim(coalesce(p_timezone, ''));
  v_household_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if v_name = '' or length(v_name) > 100 then
    raise exception 'invalid_name';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    raise exception 'invalid_timezone';
  end if;
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception 'already_in_household';
  end if;

  insert into public.households (name, timezone)
  values (v_name, v_tz)
  returning id into v_household_id;

  insert into public.household_members (household_id, user_id)
  values (v_household_id, v_uid);

  -- SEED HOOK: defaults for this household.
  perform private.seed_task_lists(v_household_id);
  perform private.seed_shopping_list(v_household_id);
  perform private.seed_file_groups(v_household_id);

  return v_household_id;
exception
  when unique_violation then
    -- concurrent create/join by the same user hit unique (user_id)
    raise exception 'already_in_household';
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: household_id, storage_path, name, type and size are fixed at insert;
-- only the description and group can change (FILES-007). uploaded_by comes from the default.
-- ---------------------------------------------------------------------------
revoke all on public.file_groups, public.files from anon, authenticated;

grant select, delete on public.file_groups to authenticated;
grant insert (household_id, name) on public.file_groups to authenticated;
grant update (name) on public.file_groups to authenticated;

grant select, delete on public.files to authenticated;
grant insert (id, household_id, group_id, storage_path, original_name, description, mime_type, size_bytes)
  on public.files to authenticated;
grant update (description, group_id) on public.files to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: members only.
-- ---------------------------------------------------------------------------
alter table public.file_groups enable row level security;
alter table public.files enable row level security;

create policy file_groups_select on public.file_groups
  for select to authenticated using (private.is_member(household_id));
create policy file_groups_insert on public.file_groups
  for insert to authenticated with check (private.is_member(household_id));
create policy file_groups_update on public.file_groups
  for update to authenticated using (private.is_member(household_id)) with check (private.is_member(household_id));
create policy file_groups_delete on public.file_groups
  for delete to authenticated using (private.is_member(household_id));

create policy files_select on public.files
  for select to authenticated using (private.is_member(household_id));
create policy files_insert on public.files
  for insert to authenticated
  with check (private.is_member(household_id) and uploaded_by = (select auth.uid()));
create policy files_update on public.files
  for update to authenticated using (private.is_member(household_id)) with check (private.is_member(household_id));
create policy files_delete on public.files
  for delete to authenticated using (private.is_member(household_id));
