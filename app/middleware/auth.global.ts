import { APP_HOME, REDIRECT_QUERY, ROUTES, isAuthPage, isOnboardingPage } from '#shared/routes'
import { safeRedirect } from '#shared/validation/auth'

/**
 * Routing gate: signed out → login; signed in without a household → onboarding; else the app
 * (`/` → APP_HOME).
 * This is UX only. Data access is authorized by RLS (docs/04-AUTHORIZATION.md).
 */
export default defineNuxtRouteMiddleware(async (to) => {
  // JWT claims (verified via getClaims by @nuxtjs/supabase on server and client); offline, see offlineUserId.
  const userId = useSupabaseUser().value?.sub ?? (import.meta.client ? await offlineUserId() : null)

  if (!userId) {
    if (isAuthPage(to.path)) {
      return
    }
    return navigateTo({
      path: ROUTES.login,
      query: to.fullPath === ROUTES.home ? {} : { [REDIRECT_QUERY]: to.fullPath },
    })
  }

  const householdId = await useMembership().load(userId)
  if (import.meta.client && householdId) {
    // Remembered for starting the app offline (PWA-007, D37); removed on log out.
    writeOfflineIdentity({
      userId,
      householdId,
    })
  }

  if (!householdId) {
    if (isOnboardingPage(to.path)) {
      return
    }
    // Coming from login with an invite link as the redirect target: honour it.
    const target = isAuthPage(to.path) ? safeRedirect(to.query[REDIRECT_QUERY], ROUTES.onboarding) : ROUTES.onboarding
    return navigateTo(isOnboardingPage(target) ? target : ROUTES.onboarding)
  }

  if (isAuthPage(to.path) || isOnboardingPage(to.path)) {
    const target = isAuthPage(to.path) ? safeRedirect(to.query[REDIRECT_QUERY], APP_HOME) : APP_HOME
    return navigateTo(isAuthPage(target) || isOnboardingPage(target) || target === ROUTES.home ? APP_HOME : target)
  }

  if (to.path === ROUTES.home) {
    return navigateTo(APP_HOME, { replace: true })
  }
})

const REACHABILITY_TIMEOUT_MS = 3000

/** Can the auth server be reached at all? Any response counts; only a network failure or timeout is "no". */
async function supabaseReachable(): Promise<boolean> {
  try {
    await fetch(useRuntimeConfig().public.supabase.url, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      signal: AbortSignal.timeout(REACHABILITY_TIMEOUT_MS),
    })
    return true
  } catch {
    return false
  }
}

/**
 * Who is signed in when the JWT claims could not be checked (PWA-007, D37). Starting offline, getClaims needs the
 * network, so: the session stored on this device if it is still usable; otherwise — the session cookie expired, or
 * refreshing it needs the network — the last signed-in user saved on this device, but only while the network is
 * really unreachable. Online without a session means signed out. Routing only: no data is readable without a valid
 * session (RLS), and offline data on the device is removed on log out.
 */
async function offlineUserId(): Promise<string | null> {
  const saved = readOfflineIdentity()
  const { data, error } = await useSupabaseClient().auth.getSession()
  if (data.session) {
    return data.session.user.id
  }
  if (!saved) {
    return null
  }
  const offline = !navigator.onLine || (error !== null && error.name === 'AuthRetryableFetchError') || !(await supabaseReachable())
  return offline ? saved.userId : null
}
