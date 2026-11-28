import { API_ROUTES } from '#shared/routes'

/**
 * This device's push status (NOTIF-003, features/NOTIFICATIONS.md §5):
 * - unsupported: no service worker / Push API / Notification API here
 * - ios-install: iPhone/iPad Safari outside the installed app (iOS only allows push in a home-screen app)
 * - denied: the user blocked notifications for the site in the browser
 * - off: allowed or not asked yet, but this device is not subscribed
 * - on: subscribed and saved for this user
 */
export type PushStatus = 'checking' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'

function isIos(): boolean {
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac with touch.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** VAPID public key (base64url) → the bytes PushManager.subscribe expects. */
function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=')
  const binary = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/** The service worker registration, or null if none becomes ready (e.g. dev without a SW) within a few seconds. */
async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>(resolve => setTimeout(() => resolve(null), 5000)),
  ])
}

/** Subscribe / unsubscribe this device and send a test push. Client-only (call from onMounted or event handlers). */
export function usePushNotifications() {
  const supabase = useSupabaseClient()
  const status = useState<PushStatus>('push-status', () => 'checking')
  const busy = ref(false)

  function supported(): boolean {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  }

  async function save(subscription: PushSubscription): Promise<boolean> {
    const json = subscription.toJSON()
    const { error } = await supabase.rpc('save_push_subscription', {
      p_endpoint: subscription.endpoint,
      p_p256dh: json.keys?.p256dh ?? '',
      p_auth: json.keys?.auth ?? '',
      p_user_agent: navigator.userAgent,
    })
    return !error
  }

  /** Reads the current state; re-saves an existing subscription so this user owns it (keys may have rotated). */
  async function refreshStatus() {
    if (!supported()) {
      status.value = isIos() && !isStandalone() ? 'ios-install' : 'unsupported'
      return
    }
    if (Notification.permission === 'denied') {
      status.value = 'denied'
      return
    }
    const registration = await readyRegistration()
    if (!registration) {
      status.value = 'unsupported'
      return
    }
    const subscription = await registration.pushManager.getSubscription()
    status.value = subscription && Notification.permission === 'granted' && await save(subscription) ? 'on' : 'off'
  }

  /** Asks for permission, subscribes and saves. Resolves to an error message, or null. */
  async function enable(): Promise<string | null> {
    busy.value = true
    try {
      // The VAPID public key lives in server config (NUXT_VAPID_PUBLIC_KEY); it is public, so a route hands it out.
      const { publicKey } = await $fetch<{ publicKey: string | null }>(API_ROUTES.pushPublicKey).catch(() => ({ publicKey: null }))
      if (!publicKey) {
        return 'Notifications are not set up on the server yet.'
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        status.value = permission === 'denied' ? 'denied' : 'off'
        return permission === 'denied' ? null : 'Notifications were not allowed.'
      }
      const registration = await readyRegistration()
      if (!registration) {
        status.value = 'unsupported'
        return 'This browser could not start notifications.'
      }
      const subscription = await registration.pushManager.getSubscription()
        ?? await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(publicKey),
        })
      if (!await save(subscription)) {
        return 'Could not turn on notifications. Please try again.'
      }
      status.value = 'on'
      return null
    } catch {
      return 'Could not turn on notifications. Please try again.'
    } finally {
      busy.value = false
    }
  }

  /** Unsubscribes this device and removes its row. */
  async function disable(): Promise<string | null> {
    busy.value = true
    try {
      const registration = await readyRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint)
        await subscription.unsubscribe()
      }
      status.value = 'off'
      return null
    } catch {
      return 'Could not turn off notifications. Please try again.'
    } finally {
      busy.value = false
    }
  }

  /** POST /api/push/test → a success or error message. */
  async function sendTest(): Promise<{ ok: boolean, message: string }> {
    busy.value = true
    try {
      const result = await $fetch<{ sent: number, failed: number }>(API_ROUTES.pushTest, { method: 'POST' })
      return result.sent > 0
        ? {
            ok: true,
            message: result.sent === 1 ? 'Test notification sent.' : `Test notification sent to ${result.sent} devices.`,
          }
        : {
            ok: false,
            message: 'The test notification could not be delivered.',
          }
    } catch (err) {
      const code = (err as { data?: { statusMessage?: string } }).data?.statusMessage
      return {
        ok: false,
        message: code === 'no_devices' ? 'No device has notifications turned on.' : 'Could not send a test notification.',
      }
    } finally {
      busy.value = false
    }
  }

  return {
    status,
    busy,
    refreshStatus,
    enable,
    disable,
    sendTest,
  }
}
