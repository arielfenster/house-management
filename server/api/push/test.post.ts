import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import type { Database } from '~~/types/database.types'

/**
 * POST /api/push/test — send a test notification to the caller's devices (features/NOTIFICATIONS.md §5).
 * Runs with the user's JWT (own subscriptions only; no service role).
 *
 * → 200 { sent, failed, removed }. Errors: 401 signed out, 404 no_devices, 500 push_not_configured / load_failed.
 */
export default defineEventHandler(async (event) => {
  if (!(await serverSupabaseUser(event))) {
    throw createError({ statusCode: 401, statusMessage: 'not_authenticated' })
  }
  const client = await serverSupabaseClient<Database>(event)
  const result = await sendTestPush(client, pushSenderFromConfig(useRuntimeConfig(event)))
  if (!result.ok) {
    throw createError({ statusCode: result.status, statusMessage: result.code })
  }
  return {
    sent: result.sent,
    failed: result.failed,
    removed: result.removed,
  }
})
