import * as v from 'valibot'

// Data kept on this device for offline use (PWA-007/008, D37), in localStorage under one prefix so logging out can
// remove all of it. Only the signed-in member's own household data (shopping list, open tasks, queued changes, who is
// signed in); never gift-card codes or files. Client only; every read is validated and a bad value counts as missing.

const PREFIX = 'house:offline:'

export const OFFLINE_KEYS = {
  /** The last signed-in user and their household, for starting the app offline. */
  identity: 'identity',
  /** Open tasks snapshot (and the household timezone) of one user + household. */
  tasks: (userId: string, householdId: string) => `tasks:${userId}:${householdId}`,
  /** Shopping list snapshot of one user + household. */
  shopping: (userId: string, householdId: string) => `shopping:${userId}:${householdId}`,
  /** Changes waiting to be sent (utils/outbox.ts), per queue and user. */
  outbox: (name: string, userId: string) => `outbox:${name}:${userId}`,
} as const

export function readOffline<TSchema extends v.GenericSchema>(key: string, schema: TSchema): v.InferOutput<TSchema> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (raw === null) {
      return null
    }
    const parsed = v.safeParse(schema, JSON.parse(raw))
    return parsed.success ? parsed.output : null
  } catch {
    return null
  }
}

export function writeOffline(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage full or blocked (private mode): offline use just won't have this copy.
  }
}

export function removeOffline(key: string) {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // Nothing to do.
  }
}

/** Removes everything kept for offline use (logging out). */
export function clearOfflineData() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) {
        localStorage.removeItem(key)
      }
    }
  } catch {
    // Nothing to do.
  }
}

const identitySchema = v.object({
  userId: v.string(),
  householdId: v.string(),
})

export type OfflineIdentity = v.InferOutput<typeof identitySchema>

export function readOfflineIdentity(): OfflineIdentity | null {
  return readOffline(OFFLINE_KEYS.identity, identitySchema)
}

export function writeOfflineIdentity(identity: OfflineIdentity) {
  writeOffline(OFFLINE_KEYS.identity, identity)
}

/** True if a request failed because the network is unreachable (supabase-js reports status 0), not a server error. */
export function isNetworkFailure(result: { status?: number } | null | undefined): boolean {
  return result?.status === 0 || (typeof navigator !== 'undefined' && !navigator.onLine)
}
