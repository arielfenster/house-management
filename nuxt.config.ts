import tailwindcss from '@tailwindcss/vite'
import { APP_HOME, ROUTES } from './shared/routes'

// --primary (app/assets/css/tailwind.css), also the icon background (scripts/generate-pwa-icons.ts).
const THEME_COLOR = '#171717'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  app: {
    head: {
      // viewport-fit=cover makes env(safe-area-inset-*) non-zero (bottom bar above the iPhone home indicator).
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      // iOS home-screen app (PWA-001): short name under the icon, standalone window, light status bar.
      meta: [
        {
          name: 'apple-mobile-web-app-title',
          content: 'House',
        },
        {
          name: 'mobile-web-app-capable',
          content: 'yes',
        },
        {
          name: 'apple-mobile-web-app-status-bar-style',
          content: 'default',
        },
      ],
    },
  },
  modules: ['@nuxt/eslint', 'shadcn-nuxt', '@nuxtjs/supabase', '@vite-pwa/nuxt'],
  // vue-sonner v2 ships its toast styles separately; without them toasts render invisibly.
  css: ['~/assets/css/tailwind.css', 'vue-sonner/style.css'],
  vite: {
    plugins: [tailwindcss()],
  },
  runtimeConfig: {
    // Server only (D27): AES-256-GCM key for gift-card codes/PINs, set by NUXT_GIFT_CARD_SECRET_KEY at runtime.
    giftCardSecretKey: '',
    // Phase 5 web push: the VAPID key pair (NUXT_VAPID_PUBLIC_KEY, NUXT_VAPID_PRIVATE_KEY), its contact URL
    // (NUXT_VAPID_SUBJECT) and the shared secret the pg_cron job sends to /api/cron/reminders (NUXT_CRON_SECRET).
    // All server config; the public key reaches the browser through GET /api/push/public-key when subscribing.
    vapidPublicKey: '',
    vapidPrivateKey: '',
    vapidSubject: '',
    cronSecret: '',
  },
  supabase: {
    // Typed client everywhere: useSupabaseClient() / serverSupabaseClient(event) get this Database type.
    types: '~~/types/database.types.ts',
    // Route protection is implemented by our own middleware in FOUNDATION-008
    // (login -> onboarding -> app), so the module's built-in redirect is off.
    redirect: false,
  },
  pwa: {
    // Our own service worker (push handlers: Phase 5, NOTIF-002). @vite-pwa/nuxt v2 rejects `injectManifest` with a
    // TypeScript SW and points to `buildSW`: it bundles service-worker/sw.ts and injects the precache list (D20).
    strategies: 'buildSW',
    buildSW: {
      swSrc: 'service-worker/sw.ts',
      // App shell only: hashed build assets, icons and the manifest. SSR pages are never precached.
      // Plus the offline shell's HTML (no user data; PWA-007, D37). No other page is precached.
      globPatterns: ['**/*.{js,css,png,ico,svg,woff2}', `${ROUTES.offlineShell.slice(1)}/index.html`],
      // A prerendered route makes the module add `**/_payload.json`, which the client-only shell never has; without
      // this the build fails on the unmatched pattern. e2e/pwa.spec.ts checks what is actually precached.
      globStrict: false,
      // The module adds Nuxt's build manifests (`_nuxt/builds/*.json`, `latest.json` revisioned by content): the
      // running version and the SW's precache always agree; a new deploy arrives with the new SW (PWA-002).
    },
    // Update flow (PWA-002): a new SW waits; AppUpdatePrompt offers "Reload". Also check for a new SW hourly while the
    // app stays open (installed phones keep it open for days).
    client: {
      periodicSyncForUpdates: 3600,
    },
    // Icons: generated from public/favicon.svg, see pwa-assets.config.ts.
    pwaAssets: {
      config: true,
    },
    registerType: 'prompt',
    manifest: {
      name: 'House Management',
      short_name: 'House',
      // Stable app identity (PWA-001): start_url may change without the installed app being seen as a new one.
      id: ROUTES.home,
      description: 'Tasks, files, shopping and gift cards for your household.',
      categories: ['productivity', 'lifestyle'],
      lang: 'en',
      dir: 'ltr',
      start_url: APP_HOME,
      scope: ROUTES.home,
      display: 'standalone',
      orientation: 'portrait',
      theme_color: THEME_COLOR,
      background_color: '#ffffff',
      // Long-press the home-screen icon (Android) / right-click the dock icon (desktop) to jump straight in.
      shortcuts: [
        {
          name: 'Shopping list',
          short_name: 'Shopping',
          url: ROUTES.shopping,
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
          ],
        },
        {
          name: 'Tasks',
          short_name: 'Tasks',
          url: ROUTES.tasks,
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
          ],
        },
      ],
    },
    // Also run the SW (and serve the manifest) under `nuxt dev`.
    devOptions: {
      enabled: true,
      type: 'module',
    },
  },
  routeRules: {
    // Offline app shell (PWA-007, D37): rendered without data at build time, precached by the service worker.
    [ROUTES.offlineShell]: {
      ssr: false,
      prerender: true,
    },
    // Defense in depth (PWA-002): no browser or proxy cache keeps API responses (household data, gift-card secrets).
    '/api/**': {
      headers: {
        'cache-control': 'no-store',
      },
    },
  },
  nitro: {
    vercel: {
      functions: {
        // Same region as the Supabase project (eu-central-1, Frankfurt): SSR queries stay local (08-DEPLOYMENT.md).
        regions: ['fra1'],
      },
    },
  },
  shadcn: {
    prefix: '',
    componentDir: '@/components/ui',
  },
})
