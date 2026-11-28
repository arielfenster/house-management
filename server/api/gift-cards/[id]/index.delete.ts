import * as v from 'valibot'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import { giftCardIdSchema } from '#shared/validation/gift-cards'
import type { Database } from '~~/types/database.types'

/**
 * DELETE /api/gift-cards/:id — delete a card (manual delete, or a balance updated to 0), then its attachment.
 * Runs with the user's JWT (RLS; no service role).
 *
 * → 204. Errors: 400 invalid id, 401 signed out, 404 not visible, 500 delete failed.
 */
export default defineEventHandler(async (event) => {
  const id = v.safeParse(giftCardIdSchema, getRouterParam(event, 'id'))
  if (!id.success) {
    throw createError({ statusCode: 400, statusMessage: 'invalid_gift_card_id' })
  }
  if (!(await serverSupabaseUser(event))) {
    throw createError({ statusCode: 401, statusMessage: 'not_authenticated' })
  }
  const client = await serverSupabaseClient<Database>(event)
  const result = await deleteGiftCard(client, id.output)
  if (!result.ok) {
    throw createError({ statusCode: result.status, statusMessage: result.code })
  }
  setResponseStatus(event, 204)
  return null
})
