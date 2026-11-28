import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PushSender } from './push'

export type TestPushResult
  = | { ok: true, sent: number, failed: number, removed: number }
    | { ok: false, status: 404 | 500, code: 'no_devices' | 'push_not_configured' | 'load_failed' }

/**
 * Sends a test notification to the caller's own devices (POST /api/push/test). Runs as the user: RLS returns only
 * their subscriptions, and lets them delete their own dead ones (404/410).
 */
export async function sendTestPush(client: SupabaseClient<Database>, sender: PushSender | null): Promise<TestPushResult> {
  if (!sender) {
    return {
      ok: false,
      status: 500,
      code: 'push_not_configured',
    }
  }
  const { data: subscriptions, error } = await client.from('push_subscriptions').select('id, endpoint, p256dh, auth')
  if (error) {
    return {
      ok: false,
      status: 500,
      code: 'load_failed',
    }
  }
  if (!subscriptions.length) {
    return {
      ok: false,
      status: 404,
      code: 'no_devices',
    }
  }
  let sent = 0
  let failed = 0
  let removed = 0
  for (const subscription of subscriptions) {
    const result = await sender(subscription, {
      title: 'Test notification',
      body: 'Reminders will show up like this.',
      url: '/notifications',
      tag: 'test',
    })
    if (result.ok) {
      sent++
      continue
    }
    failed++
    if (result.gone) {
      await client.from('push_subscriptions').delete().eq('id', subscription.id)
      removed++
    }
  }
  return {
    ok: true,
    sent,
    failed,
    removed,
  }
}
