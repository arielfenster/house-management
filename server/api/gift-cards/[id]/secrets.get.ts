import * as v from 'valibot'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import { giftCardIdSchema } from '#shared/validation/gift-cards'
import type { Database } from '~~/types/database.types'

/**
 * GET /api/gift-cards/:id/secrets — the card's decrypted code and PIN (D27), for **Show gift card** and edit.
 * Runs with the user's JWT: RLS decides whether the card is visible (no service role). Never cached.
 *
 * → 200 { code, pin }. Errors: 400 invalid id, 401 signed out, 404 not visible, 500 key missing / undecryptable.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const id = v.safeParse(giftCardIdSchema, getRouterParam(event, 'id'))
  if (!id.success) {
    throw createError({ statusCode: 400, statusMessage: 'invalid_gift_card_id' })
  }
  if (!(await serverSupabaseUser(event))) {
    throw createError({ statusCode: 401, statusMessage: 'not_authenticated' })
  }
  const client = await serverSupabaseClient<Database>(event)
  const key = parseSecretKey(useRuntimeConfig(event).giftCardSecretKey)
  const result = await readGiftCardSecrets(client, key, id.output)
  if (!result.ok) {
    throw createError({ statusCode: result.status, statusMessage: result.code })
  }
  return result.value
})
