import * as v from 'valibot'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import { giftCardIdSchema } from '#shared/validation/gift-cards'
import type { Database } from '~~/types/database.types'

/**
 * PUT /api/gift-cards/:id/secrets — encrypt and store the card's code and/or PIN (D27).
 * Body { code?: string | null, pin?: string | null }: omitted = unchanged, '' or null = cleared.
 * Runs with the user's JWT: RLS decides whether the card is visible (no service role).
 *
 * → 204. Errors: 400 invalid id/body, 401 signed out, 404 not visible, 500 key missing / write failed.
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
  const result = await writeGiftCardSecrets(client, key, id.output, await readBody(event))
  if (!result.ok) {
    throw createError({ statusCode: result.status, statusMessage: result.code })
  }
  setResponseStatus(event, 204)
  return null
})
