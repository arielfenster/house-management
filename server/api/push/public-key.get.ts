/**
 * GET /api/push/public-key — the VAPID public key the browser subscribes with (NOTIF-003). It is public by design
 * (every push subscription carries it); it lives in server config as NUXT_VAPID_PUBLIC_KEY, so it is handed out
 * here instead of through the public runtime config. No sign-in needed.
 *
 * → 200 { publicKey } (null when not configured).
 */
export default defineEventHandler((event) => {
  const { vapidPublicKey } = useRuntimeConfig(event)
  return {
    publicKey: vapidPublicKey || null,
  }
})
