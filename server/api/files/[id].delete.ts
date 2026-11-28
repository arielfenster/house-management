import * as v from 'valibot'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import { fileIdSchema } from '#shared/validation/files'
import type { Database } from '~~/types/database.types'

/**
 * DELETE /api/files/:id — delete a file's object, then its row, as the signed-in user (FILES-008, docs/04
 * "Storage"). A server route so the two steps run in a fixed order with one result for the client. Runs with the
 * user's JWT: RLS and the storage policies decide (no service role).
 *
 * → 204. Errors: 400 invalid id, 401 signed out, 404 file not visible, 502 object could not be removed
 * (metadata kept), 500 row could not be removed.
 */
export default defineEventHandler(async (event) => {
  const id = v.safeParse(fileIdSchema, getRouterParam(event, 'id'))
  if (!id.success) {
    throw createError({ statusCode: 400, statusMessage: 'invalid_file_id' })
  }
  if (!(await serverSupabaseUser(event))) {
    throw createError({ statusCode: 401, statusMessage: 'not_authenticated' })
  }
  const client = await serverSupabaseClient<Database>(event)
  const result = await deleteFile(client, id.output)
  if (!result.ok) {
    throw createError({ statusCode: result.status, statusMessage: result.code })
  }
  setResponseStatus(event, 204)
  return null
})
