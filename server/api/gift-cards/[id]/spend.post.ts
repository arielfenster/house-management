import * as v from 'valibot'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import { giftCardIdSchema, spendBodySchema } from '#shared/validation/gift-cards'
import type { Database } from '~~/types/database.types'

/**
 * POST /api/gift-cards/:id/spend — record spending (D28). Body { amount: "75.50" } (decimal string, > 0, ≤ 2
 * decimals). The spend_gift_card RPC subtracts atomically or deletes the card at exactly zero; a deleted card's
 * attachment is then removed. Runs with the user's JWT (RLS; no service role).
 *
 * → 200 { remaining, deleted }. Errors: 400 invalid id/amount, 401 signed out, 404 not visible,
 * 409 balance_unknown / insufficient_balance.
 */
export default defineEventHandler(async (event) => {
  const id = v.safeParse(giftCardIdSchema, getRouterParam(event, 'id'))
  if (!id.success) {
    throw createError({ statusCode: 400, statusMessage: 'invalid_gift_card_id' })
  }
  const body = v.safeParse(spendBodySchema, (await readBody(event)) ?? {})
  if (!body.success) {
    throw createError({ statusCode: 400, statusMessage: 'invalid_amount' })
  }
  if (!(await serverSupabaseUser(event))) {
    throw createError({ statusCode: 401, statusMessage: 'not_authenticated' })
  }
  const client = await serverSupabaseClient<Database>(event)
  const result = await spendGiftCard(client, id.output, body.output.amount)
  if (!result.ok) {
    throw createError({ statusCode: result.status, statusMessage: result.code })
  }
  return {
    remaining: result.remaining,
    deleted: result.deleted,
  }
})
