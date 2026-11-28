-- GIFT-001: gift_cards table, RLS and the spend_gift_card RPC
-- (docs/03-DATABASE-SCHEMA.md "gift_cards", docs/04-AUTHORIZATION.md "Gift cards", features/GIFT-CARDS.md, D26–D31).
--
-- Household-shared only (D30): any member may read and change any card of the household, as files and shopping.
-- No history table (D28): spending only changes current_balance. A balance is never stored as 0: a card whose
-- balance reaches exactly zero is deleted (spend_gift_card, or the delete route for a manual update to 0).
-- code_secret / pin_secret hold ciphertext written by the Nuxt server (D27, `v1:<iv>:<tag>:<data>`, base64url);
-- the format check stops plaintext from being stored by mistake.
-- Attachments live in the existing private `household-files` bucket under `{household_id}/{id}/{name}` (D26), so
-- the bucket's storage policies apply unchanged. They are columns here, not `files` rows (never shown on /files).
-- Clients supply `id` on insert (optimistic rows; the attachment is uploaded under it). Tests: GIFT-002.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------
create table public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- set null: a household card survives a deleted account (as files).
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  merchant text not null check (length(btrim(merchant)) between 1 and 100),
  name text check (length(btrim(name)) between 1 and 100),
  -- A fixed behavior switch for the form (features/GIFT-CARDS.md §6), not a user category.
  access_type text not null check (access_type in ('code', 'barcode', 'account', 'prepaid', 'other')),
  -- null = unknown. Never 0 (D28).
  current_balance numeric(12, 2) check (current_balance > 0),
  currency text not null default 'ILS' check (currency ~ '^[A-Z]{3}$'),
  -- Set by trigger whenever current_balance changes; not client-writable.
  balance_updated_at timestamptz,
  -- Household-local calendar date.
  expires_on date,
  code_secret text check (length(code_secret) <= 1000 and code_secret ~ '^v[0-9]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$'),
  pin_secret text check (length(pin_secret) <= 1000 and pin_secret ~ '^v[0-9]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$'),
  website_url text check (length(website_url) <= 2000 and website_url ~* '^https?://[^[:space:]]+$'),
  instructions text check (length(instructions) between 1 and 2000),
  attachment_path text unique,
  attachment_name text check (length(btrim(attachment_name)) between 1 and 255),
  attachment_mime text check (
    attachment_mime in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf')
  ),
  -- 15 MB, the household-files bucket limit.
  attachment_size bigint check (attachment_size between 0 and 15728640),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The attachment columns are set and cleared together.
  constraint gift_cards_attachment_complete check (
    (attachment_path is null and attachment_name is null and attachment_mime is null and attachment_size is null)
    or (attachment_path is not null and attachment_name is not null and attachment_mime is not null and attachment_size is not null)
  ),
  -- One object per card, under the card's own household and id (the bucket's path rule: `{uuid}/{uuid}/{name}`).
  constraint gift_cards_attachment_path_check check (
    attachment_path ~ ('^' || household_id::text || '/' || id::text || '/[^/]+$')
  )
);

-- List order (expiry) per household; later also expiry reminders.
create index gift_cards_household_expires_idx on public.gift_cards (household_id, expires_on);
create index gift_cards_created_by_idx on public.gift_cards (created_by);

-- ---------------------------------------------------------------------------
-- Triggers: updated_at; balance_updated_at follows every change of current_balance.
-- ---------------------------------------------------------------------------
create function private.gift_cards_set_balance_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.balance_updated_at := case when new.current_balance is not null then now() end;
  elsif new.current_balance is distinct from old.current_balance then
    new.balance_updated_at := now();
  else
    new.balance_updated_at := old.balance_updated_at;
  end if;
  return new;
end;
$$;

revoke all on function private.gift_cards_set_balance_updated_at() from public, anon, authenticated;

create trigger gift_cards_set_updated_at
  before update on public.gift_cards
  for each row execute function private.set_updated_at();

create trigger gift_cards_set_balance_updated_at
  before insert or update on public.gift_cards
  for each row execute function private.gift_cards_set_balance_updated_at();

-- ---------------------------------------------------------------------------
-- spend_gift_card: subtract an amount; delete the card when it reaches exactly zero (D28).
-- Security invoker: RLS applies (members may update/delete their household's cards anyway).
-- The row is locked first, so concurrent spends by two members run one after the other and the second
-- sees the first one's result: never a negative balance, never two deletes.
-- Returns the remaining balance (0 when deleted), whether the card was deleted, and the attachment object
-- the caller must remove after a delete (null otherwise).
-- ---------------------------------------------------------------------------
create function public.spend_gift_card(p_id uuid, p_amount numeric)
returns table (remaining numeric, deleted boolean, attachment_path text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_balance numeric(12, 2);
  v_path text;
  v_remaining numeric(12, 2);
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 9999999999.99 then
    raise exception 'invalid_amount';
  end if;

  select g.current_balance, g.attachment_path
  into v_balance, v_path
  from public.gift_cards g
  where g.id = p_id
  for update;

  if not found then
    raise exception 'gift_card_not_found';
  end if;
  if v_balance is null then
    raise exception 'balance_unknown';
  end if;
  if p_amount > v_balance then
    raise exception 'insufficient_balance';
  end if;

  if p_amount = v_balance then
    delete from public.gift_cards g where g.id = p_id;
    return query select 0::numeric, true, v_path;
    return;
  end if;

  update public.gift_cards g
  set current_balance = g.current_balance - p_amount
  where g.id = p_id
  returning g.current_balance into v_remaining;

  return query select v_remaining::numeric, false, null::text;
end;
$$;

revoke all on function public.spend_gift_card(uuid, numeric) from public, anon;
grant execute on function public.spend_gift_card(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges: household_id is fixed at insert; created_by comes from the default; balance_updated_at,
-- created_at and updated_at are written by the database only.
-- ---------------------------------------------------------------------------
revoke all on public.gift_cards from anon, authenticated;

grant select, delete on public.gift_cards to authenticated;
grant insert (
  id, household_id, merchant, name, access_type, current_balance, currency, expires_on,
  code_secret, pin_secret, website_url, instructions,
  attachment_path, attachment_name, attachment_mime, attachment_size
) on public.gift_cards to authenticated;
grant update (
  merchant, name, access_type, current_balance, currency, expires_on,
  code_secret, pin_secret, website_url, instructions,
  attachment_path, attachment_name, attachment_mime, attachment_size
) on public.gift_cards to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: members only (D30).
-- ---------------------------------------------------------------------------
alter table public.gift_cards enable row level security;

create policy gift_cards_select on public.gift_cards
  for select to authenticated using (private.is_member(household_id));
create policy gift_cards_insert on public.gift_cards
  for insert to authenticated
  with check (private.is_member(household_id) and created_by = (select auth.uid()));
create policy gift_cards_update on public.gift_cards
  for update to authenticated using (private.is_member(household_id)) with check (private.is_member(household_id));
create policy gift_cards_delete on public.gift_cards
  for delete to authenticated using (private.is_member(household_id));
