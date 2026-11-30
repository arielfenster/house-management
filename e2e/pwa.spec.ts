import { expect, test } from '@playwright/test'
import { API_ROUTES, ROUTES } from '../shared/routes'
import { signUpWithHousehold } from './support/session'
import { deleteUser, newUser } from './support/users'

// PWA-002: the service worker caches the app shell only. After real use (pages, Supabase reads/writes, API routes)
// its caches hold nothing but static build files: no rendered pages, no `/api/*`, no Supabase responses. The one HTML
// page is the offline shell (PWA-007), prerendered without data.

/** Static shell files: hashed Nuxt assets, Nuxt's build manifests, icons, the web manifest, the offline shell. */
const SHELL_FILE = new RegExp(`^/(?:_nuxt/[\\w.-]+\\.(?:js|css)|_nuxt/builds/(?:meta/)?[\\w.-]+\\.json|[\\w.-]+\\.(?:png|ico|svg|webmanifest))$|^${ROUTES.offlineShell}$`)

test('service worker caches only the app shell', { tag: '@critical' }, async ({ page }, testInfo) => {
  const user = newUser(testInfo.project.name)

  try {
    await signUpWithHousehold(page, user)

    // Wait until the service worker controls the page (first install claims it right away).
    await page.waitForFunction(async () => {
      await navigator.serviceWorker.ready
      return navigator.serviceWorker.controller !== null
    })

    // Use the app: Supabase reads and a write, then an API route.
    await page.goto(ROUTES.shopping)
    const input = page.getByPlaceholder(/add an item/i).first()
    await input.fill('Milk')
    await input.press('Enter')
    await expect(page.getByText('Milk')).toBeVisible()
    await page.goto(ROUTES.tasks)
    const apiResponse = await page.request.get(API_ROUTES.pushPublicKey)
    expect(apiResponse.headers()['cache-control']).toBe('no-store')

    const origin = new URL(page.url()).origin
    const cached = await page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const request of await cache.keys()) {
          urls.push(request.url)
        }
      }
      return urls
    })

    expect(cached.some(url => new URL(url).pathname === ROUTES.offlineShell)).toBe(true)
    const unexpected = cached.filter((url) => {
      const parsed = new URL(url)
      return parsed.origin !== origin || !SHELL_FILE.test(parsed.pathname)
    })
    expect(unexpected).toEqual([])
  } finally {
    await deleteUser(user.email)
  }
})
