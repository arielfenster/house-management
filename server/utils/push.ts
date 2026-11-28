import webpush from 'web-push'
import type { PushPayload } from '../../shared/push-payload'

/**
 * Web push delivery (features/NOTIFICATIONS.md), shared by the test push and the reminder job. The sender is a
 * plain function so tests can replace it (no network). VAPID keys come from runtime config (server only).
 */

export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

export type PushResult
  = | { ok: true }
    | { ok: false, gone: boolean, error: string }

export type PushSender = (target: PushTarget, payload: PushPayload) => Promise<PushResult>

export interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

/** A sender using web-push with these VAPID keys, or null when they are not configured. */
export function createPushSender(vapid: VapidConfig): PushSender | null {
  if (!vapid.publicKey || !vapid.privateKey || !vapid.subject) {
    return null
  }
  const options = {
    vapidDetails: {
      subject: vapid.subject,
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
    },
    // A reminder older than a day is no use.
    TTL: 24 * 60 * 60,
    urgency: 'normal' as const,
  }
  return async (target, payload) => {
    try {
      await webpush.sendNotification(
        {
          endpoint: target.endpoint,
          keys: {
            p256dh: target.p256dh,
            auth: target.auth,
          },
        },
        JSON.stringify(payload),
        options,
      )
      return {
        ok: true,
      }
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode
      return {
        ok: false,
        // 404/410: the subscription expired or was revoked; delete it (features/NOTIFICATIONS.md §9).
        gone: statusCode === 404 || statusCode === 410,
        error: `${statusCode ?? 'network'}: ${String((err as Error).message ?? err).slice(0, 200)}`,
      }
    }
  }
}

/** The configured sender for this request's runtime config. */
export function pushSenderFromConfig(config: { vapidPrivateKey: string, vapidSubject: string, public: { vapidPublicKey: string } }): PushSender | null {
  return createPushSender({
    publicKey: config.public.vapidPublicKey,
    privateKey: config.vapidPrivateKey,
    subject: config.vapidSubject,
  })
}
