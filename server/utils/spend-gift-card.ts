import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { GiftCardError } from '../../shared/validation/gift-cards'

/** Attachments live in the shared private bucket (D26). */
const BUCKET = 'household-files'

export type GiftCardActionFailure = { ok: false, status: 400 | 404 | 409 | 500, code: GiftCardError }

function failure(status: 400 | 404 | 409 | 500, code: GiftCardError): GiftCardActionFailure {
  return {
    ok: false,
    status,
    code,
  }
}

/** Best-effort removal of a deleted card's attachment; a failure leaves an orphan object (logged, D26). */
async function removeAttachment(client: SupabaseClient<Database>, path: string | null): Promise<void> {
  if (!path) {
    return
  }
  const { error } = await client.storage.from(BUCKET).remove([path])
  if (error) {
    console.warn(`gift card attachment not removed: ${path}: ${error.message}`)
  }
}

export type SpendGiftCardResult
  = | { ok: true, remaining: number, deleted: boolean }
    | GiftCardActionFailure

const RPC_ERRORS: Record<string, { status: 400 | 404 | 409, code: GiftCardError }> = {
  invalid_amount: { status: 400, code: 'invalid_amount' },
  gift_card_not_found: { status: 404, code: 'gift_card_not_found' },
  balance_unknown: { status: 409, code: 'balance_unknown' },
  insufficient_balance: { status: 409, code: 'insufficient_balance' },
}

/**
 * Records spending as the user behind `client` (POST /api/gift-cards/:id/spend, D28): the spend_gift_card RPC
 * subtracts atomically, or deletes the card when the amount equals the balance; then a deleted card's
 * attachment is removed. `amountMinor` is in minor units (validated > 0 by the route).
 */
export async function spendGiftCard(client: SupabaseClient<Database>, id: string, amountMinor: number): Promise<SpendGiftCardResult> {
  // Minor units → a number with at most 2 decimals; its JSON text is the exact decimal (e.g. 30.1).
  const { data, error } = await client.rpc('spend_gift_card', { p_id: id, p_amount: amountMinor / 100 })
  if (error) {
    const known = RPC_ERRORS[error.message]
    return known ? failure(known.status, known.code) : failure(500, 'save_failed')
  }
  const row = data[0]
  if (!row) {
    return failure(500, 'save_failed')
  }
  if (row.deleted) {
    await removeAttachment(client, row.attachment_path)
  }
  return {
    ok: true,
    remaining: row.remaining,
    deleted: row.deleted,
  }
}

export type DeleteGiftCardResult = { ok: true } | GiftCardActionFailure

/**
 * Deletes a card as the user (DELETE /api/gift-cards/:id): the row first (RLS decides), then its attachment,
 * best-effort. Same order as a card used up by spending, so both paths behave alike.
 */
export async function deleteGiftCard(client: SupabaseClient<Database>, id: string): Promise<DeleteGiftCardResult> {
  const { data, error } = await client.from('gift_cards').delete().eq('id', id).select('attachment_path')
  if (error) {
    return failure(500, 'delete_failed')
  }
  const row = data[0]
  if (!row) {
    return failure(404, 'gift_card_not_found')
  }
  await removeAttachment(client, row.attachment_path)
  return {
    ok: true,
  }
}
