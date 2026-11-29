<script setup lang="ts">
import { toast } from 'vue-sonner'

// Update flow (PWA-002): when a new version's service worker is waiting, offer a reload instead of swapping assets
// under an open page. The user picks the moment (e.g. after finishing a form). Renders nothing itself.
const pwa = usePWA()
const TOAST_ID = 'app-update'

watch(() => pwa?.needRefresh, (needRefresh) => {
  if (!needRefresh) {
    return
  }
  toast('A new version is available.', {
    id: TOAST_ID,
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: 'Reload',
      onClick: () => {
        // Activates the waiting SW (SKIP_WAITING), then reloads once it controls the page.
        void pwa?.updateServiceWorker(true)
      },
    },
  })
}, { immediate: true })

// Phones keep the installed app open in the background for days: look for a new version whenever it comes back.
const UPDATE_CHECK_MIN_MS = 5 * 60 * 1000
let lastCheck = 0

function checkForUpdate() {
  if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - lastCheck < UPDATE_CHECK_MIN_MS) {
    return
  }
  lastCheck = Date.now()
  void navigator.serviceWorker?.getRegistration().then(registration => registration?.update()).catch(() => {})
}

onMounted(() => {
  lastCheck = Date.now()
  document.addEventListener('visibilitychange', checkForUpdate)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', checkForUpdate)
})
</script>

<template>
  <span hidden />
</template>
