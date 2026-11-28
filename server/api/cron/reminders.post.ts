import { timingSafeEqual } from 'node:crypto'
import { serverSupabaseServiceRole } from '#supabase/server'
import type { Database } from '~~/types/database.types'

/**
 * POST /api/cron/reminders — the hourly reminder run, called by the pg_cron job (NOTIF-008, D7) with the shared
 * secret in `x-cron-secret`. The only route that uses the service role (docs/04-AUTHORIZATION.md); it never reads
 * anything from the request but the secret.
 *
 * → 200 summary { due, claimed, sent, failed, noDevices, removedSubscriptions }.
 * Errors: 401 wrong/missing secret, 503 cron secret or push keys not configured.
 */
function secretMatches(given: string | undefined, expected: string): boolean {
  if (!given) {
    return false
  }
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  if (!config.cronSecret) {
    throw createError({ statusCode: 503, statusMessage: 'cron_not_configured' })
  }
  if (!secretMatches(getHeader(event, 'x-cron-secret'), config.cronSecret)) {
    throw createError({ statusCode: 401, statusMessage: 'invalid_cron_secret' })
  }
  const sender = pushSenderFromConfig(config)
  if (!sender) {
    throw createError({ statusCode: 503, statusMessage: 'push_not_configured' })
  }
  const admin = serverSupabaseServiceRole<Database>(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return processReminders(admin, sender)
})
