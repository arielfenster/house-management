// Catch the browser's install prompt as early as possible; the account sheet shows it later (use-pwa-install.ts).
export default defineNuxtPlugin(() => {
  listenForInstallPrompt()
})
