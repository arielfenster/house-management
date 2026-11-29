/**
 * Install guidance (PWA-001), shown in the account sheet:
 * - installed: running as the home-screen app (or just installed from here); nothing to show
 * - prompt: the browser offered its install prompt (Chrome/Edge on Android and desktop); an Install button opens it
 * - ios: iPhone/iPad, which has no install prompt; explain Share → Add to Home Screen
 * - manual: anything else; point to the browser menu
 */
export type PwaInstallState = 'checking' | 'installed' | 'prompt' | 'ios' | 'manual'

/** Chromium's `beforeinstallprompt` event (not in the DOM typings). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

// Module-level, not useState: the event fires once, often before any component mounts (captured by the
// pwa-install.client plugin), and must not be wrapped in a deep proxy (`prompt()` needs the real event).
const deferredPrompt = shallowRef<BeforeInstallPromptEvent | null>(null)
const justInstalled = ref(false)

/** Called once by app/plugins/pwa-install.client.ts. */
export function listenForInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Keep Chrome's mini-infobar away; the account sheet offers the prompt instead.
    event.preventDefault()
    deferredPrompt.value = event as BeforeInstallPromptEvent
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt.value = null
    justInstalled.value = true
  })
}

export function usePwaInstall() {
  const mounted = ref(false)
  onMounted(() => {
    mounted.value = true
  })

  const state = computed<PwaInstallState>(() => {
    if (!mounted.value) {
      return 'checking'
    }
    if (justInstalled.value || isStandalone()) {
      return 'installed'
    }
    if (deferredPrompt.value) {
      return 'prompt'
    }
    return isIos() ? 'ios' : 'manual'
  })

  /** Opens the browser's install prompt (one use per event; the browser may fire a new one later). */
  async function install() {
    const event = deferredPrompt.value
    if (!event) {
      return
    }
    deferredPrompt.value = null
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') {
      justInstalled.value = true
    }
  }

  return {
    state,
    install,
  }
}
