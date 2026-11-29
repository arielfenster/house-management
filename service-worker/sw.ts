/// <reference lib="webworker" />
// Our own service worker, compiled by @vite-pwa/nuxt (`buildSW` strategy, see nuxt.config.ts and D20).
// Phase 0 scope (docs/02-ARCHITECTURE.md "PWA strategy"): precache the built app shell (hashed JS/CSS,
// icons, web and Nuxt build manifests) and nothing else. No navigation fallback: pages are server-rendered and need a session.
// No runtime caching: `/api/*` and Supabase requests always go to the network.
// Phase 5 (NOTIF-002): push messages are shown as notifications; tapping one opens (or focuses) the app at the
// payload's path, e.g. `/tasks?task=<id>` (features/NOTIFICATIONS.md).
import { clientsClaim } from '@vite-pwa/workbox-swkit/core'
import { cleanupOutdatedCaches, precacheAndRoute } from '@vite-pwa/workbox-swkit/precaching'
import { parsePushPayload, safeNotificationPath } from '../shared/push-payload'

declare const self: ServiceWorkerGlobalScope

// Replaced at build time with the list of files to precache.
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// Update flow (PWA-002): the first install takes control right away (clientsClaim). A later version waits, so open
// pages keep a consistent set of assets, until the app asks for it ("Reload" in AppUpdatePrompt sends SKIP_WAITING)
// or every app window is closed.
clientsClaim()

self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

self.addEventListener('push', (event) => {
  let data: unknown
  try {
    data = event.data?.json() ?? null
  } catch {
    data = null
  }
  const payload = parsePushPayload(data)
  if (!payload) {
    return
  }
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    tag: payload.tag,
    icon: '/pwa-192x192.png',
    badge: '/pwa-64x64.png',
    data: { url: payload.url },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = safeNotificationPath((event.notification.data as { url?: unknown } | null)?.url)
  const target = new URL(path, self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // Reuse an open app window: focus it and navigate it to the task.
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus()
        await client.navigate(target)
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})
