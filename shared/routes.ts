/**
 * App route paths. Pages are file-based (`app/pages/*`), so each value must match its page file:
 * renaming a page means updating it here.
 */
export const ROUTES = {
  home: '/',
  login: '/login',
  signup: '/signup',
  onboarding: '/onboarding',
  /** Invite link prefix: `/join/<invite code>` (see `joinPath`). */
  join: '/join/',
  tasks: '/tasks',
  files: '/files',
  shopping: '/shopping',
  giftCards: '/gift-cards',
  notifications: '/notifications',
  /**
   * Offline app shell (PWA-007, D37): an empty client-rendered page, prerendered at build time and precached. The
   * service worker serves it for any page it cannot load from the network; the app then renders that page itself.
   * Not a page of its own (no `app/pages` file).
   */
  offlineShell: '/offline-shell',
} as const

/** Where members land: `/` redirects here (docs/05-UI-UX-GUIDELINES.md, no dashboard). */
export const APP_HOME = ROUTES.tasks

/** Query parameter carrying the page to return to after login/signup (`/login?redirect=/join/abc`). */
export const REDIRECT_QUERY = 'redirect'

/** Query parameter pre-filling the invite code on onboarding (`/onboarding?code=…`, set by `/join/<code>`). */
export const INVITE_CODE_QUERY = 'code'

/** Invite link path for a household invite code. */
export function joinPath(inviteCode: string): string {
  return `${ROUTES.join}${encodeURIComponent(inviteCode)}`
}

/** Path without query string or hash (`/join/abc?x=1` → `/join/abc`). */
function pathname(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? path
}

/** Login and signup: only for signed-out users. */
export function isAuthPage(path: string): boolean {
  const p = pathname(path)
  return p === ROUTES.login || p === ROUTES.signup
}

/** Pages a signed-in user without a household may visit (invite links work before onboarding). */
export function isOnboardingPage(path: string): boolean {
  const p = pathname(path)
  return p === ROUTES.onboarding || p.startsWith(ROUTES.join)
}

/** Server API routes (`server/api/*`), so client code never hard-codes their paths. */
export const API_ROUTES = {
  /** POST: complete a task (body `{ expectedDueDate }`), see server/api/tasks/[id]/complete.post.ts. */
  completeTask: (taskId: string) => `/api/tasks/${encodeURIComponent(taskId)}/complete`,
  /** DELETE: delete a file (object, then row), see server/api/files/[id].delete.ts. */
  file: (fileId: string) => `/api/files/${encodeURIComponent(fileId)}`,
  /** GET / PUT: a gift card's decrypted code and PIN, see server/api/gift-cards/[id]/secrets.*.ts (D27). */
  giftCardSecrets: (cardId: string) => `/api/gift-cards/${encodeURIComponent(cardId)}/secrets`,
  /** POST: record spending (body `{ amount }`), see server/api/gift-cards/[id]/spend.post.ts. */
  giftCardSpend: (cardId: string) => `/api/gift-cards/${encodeURIComponent(cardId)}/spend`,
  /** DELETE: delete a gift card (row, then its attachment), see server/api/gift-cards/[id]/index.delete.ts. */
  giftCard: (cardId: string) => `/api/gift-cards/${encodeURIComponent(cardId)}`,
  /** POST: send a test notification to the caller's devices, see server/api/push/test.post.ts. */
  pushTest: '/api/push/test',
  /** GET: the VAPID public key the browser subscribes with, see server/api/push/public-key.get.ts. */
  pushPublicKey: '/api/push/public-key',
} as const
