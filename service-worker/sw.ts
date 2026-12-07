/// <reference lib="webworker" />
// Our own service worker, compiled by @vite-pwa/nuxt (`buildSW` strategy, see nuxt.config.ts and D20).
// Caching (docs/02-ARCHITECTURE.md "PWA strategy"): precache the built app shell (hashed JS/CSS, icons, web and Nuxt
// build manifests, and the data-free offline shell page) and nothing else. No runtime caching: pages, `/api/*` and
// Supabase requests always go to the network and are never stored.
// Offline start (PWA-007, D37): a page request that fails, or takes too long, is answered with the precached offline
// shell; the app then renders the page in the browser from data saved on the device (shopping list).
// Phase 5 (NOTIF-002): push messages are shown as notifications; tapping one opens (or focuses) the app at the
// payload's path, e.g. `/tasks?task=<id>` (features/NOTIFICATIONS.md).
import { clientsClaim } from '@vite-pwa/workbox-swkit/core'
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from '@vite-pwa/workbox-swkit/precaching'
import { NavigationRoute, registerRoute } from '@vite-pwa/workbox-swkit/routing'
import { parsePushPayload, safeNotificationPath } from '../shared/push-payload'
import { ROUTES } from '../shared/routes'

declare const self: ServiceWorkerGlobalScope

// Replaced at build time with the list of files to precache.
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// A slow page (weak signal in a shop) falls back to the shell after this long; the shell also works online.
const NAVIGATION_TIMEOUT_MS = 4000

async function pageOrOfflineShell(request: Request): Promise<Response> {
  // A navigation request cannot be re-created with an AbortSignal, so race it against a timer instead.
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), NAVIGATION_TIMEOUT_MS)
  })
  try {
    return await Promise.race([fetch(request), timeout])
  } catch {
    const shell = await matchPrecache(ROUTES.offlineShell)
    return shell ?? Response.error()
  } finally {
    clearTimeout(timer)
  }
}

registerRoute(new NavigationRoute(({ request }) => pageOrOfflineShell(request), {
  denylist: [/^\/api\//],
}))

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
    // Status-bar icon (FB-017): Android uses only its alpha channel, so it must be a white shape on transparency;
    // the app icon (opaque square) showed as a plain box. Source: scripts/notification-badge.svg.
    badge: '/notification-badge.png',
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
