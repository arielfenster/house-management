/**
 * The JSON body of a web push message (features/NOTIFICATIONS.md), built by the server (reminder job, test push)
 * and read by the service worker (service-worker/sw.ts). Keep it small: push services cap payloads at ~4 KB.
 */
export interface PushPayload {
  title: string
  body: string
  /** Same-origin path opened when the notification is tapped, e.g. `/tasks?task=<id>`. */
  url: string
  /** Notifications with the same tag replace each other (one per task occurrence). */
  tag?: string
}

/** Accepts only a same-origin path (`/…`, not `//host`), so a payload can never open another site. */
export function safeNotificationPath(url: unknown): string {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : '/'
}

/** Parses a push message body; null when it is not a valid payload. */
export function parsePushPayload(data: unknown): PushPayload | null {
  if (!data || typeof data !== 'object') {
    return null
  }
  const value = data as Record<string, unknown>
  if (typeof value.title !== 'string' || typeof value.body !== 'string') {
    return null
  }
  return {
    title: value.title.slice(0, 200),
    body: value.body.slice(0, 500),
    url: safeNotificationPath(value.url),
    tag: typeof value.tag === 'string' ? value.tag.slice(0, 200) : undefined,
  }
}
