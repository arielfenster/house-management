import type * as v from 'valibot'
import { toast } from 'vue-sonner'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/types/database.types'
import type { OpOutcome } from '#shared/outbox'

// A per-user queue of changes made offline (PWA-007/008, D37), kept in localStorage so it survives closing the app,
// and sent in order when the connection is back. Client only. One queue per feature (shopping items, task
// completions), each defined once with `defineOutbox`; its state lives at module level, so it outlives the page and
// is sent from any page (plugins/outbox.client.ts).

export interface OutboxConfig<TOp> {
  /** Storage name (the key also holds the user id). */
  name: string
  schema: v.GenericSchema<unknown, TOp[]>
  /** Runs one change and says how it ended. Also used online, so both paths share the same rules. */
  run: (supabase: SupabaseClient<Database>, op: TOp) => Promise<OpOutcome>
  /** Toast after sending queued changes, or null. */
  summary: (done: number, skipped: number, failed: number) => string | null
  /** How many changes the queue holds, as shown to the user (default: one per entry). */
  count?: (ops: TOp[]) => number
}

const RETRY_MS = 30_000

export function defineOutbox<TOp>(config: OutboxConfig<TOp>) {
  const ops = ref<TOp[]>([]) as Ref<TOp[]>
  const syncing = ref(false)
  let loadedFor: string | null = null
  let flushing: Promise<void> | null = null
  let autoFlushStarted = false
  const flushedListeners = new Set<() => void>()

  return function useOutbox() {
    const supabase = useSupabaseClient()
    const { membership } = useMembership()
    const userId = computed(() => membership.value?.userId ?? null)

    function key(id: string) {
      return OFFLINE_KEYS.outbox(config.name, id)
    }

    function ensureLoaded() {
      const id = userId.value
      if (!id || loadedFor === id) {
        return
      }
      loadedFor = id
      ops.value = readOffline(key(id), config.schema) ?? []
    }

    function persist() {
      if (!loadedFor) {
        return
      }
      if (ops.value.length) {
        writeOffline(key(loadedFor), ops.value)
      } else {
        removeOffline(key(loadedFor))
      }
    }

    function enqueue(op: TOp) {
      ensureLoaded()
      ops.value = [...ops.value, op]
      persist()
    }

    /** Queues a change and tries to send the queue (for callers that make the online request themselves). */
    function queue(op: TOp) {
      enqueue(op)
      void flush()
    }

    /** Removes queued changes that were not sent yet (Undo of an offline change). True if any was removed. */
    function cancel(match: (op: TOp) => boolean): boolean {
      ensureLoaded()
      const kept = ops.value.filter(op => !match(op))
      if (kept.length === ops.value.length) {
        return false
      }
      ops.value = kept
      persist()
      return true
    }

    /**
     * Sends a change now, or queues it: while offline, while earlier changes are still queued (order matters), or
     * when the request fails for lack of network. 'queued' counts as success for the caller (the change stays shown).
     */
    async function send(op: TOp): Promise<OpOutcome | 'queued'> {
      ensureLoaded()
      if (ops.value.length > 0 || !navigator.onLine) {
        enqueue(op)
        void flush()
        return 'queued'
      }
      const outcome = await config.run(supabase, op)
      if (outcome === 'network') {
        enqueue(op)
        return 'queued'
      }
      return outcome
    }

    /** Sends queued changes in order; stops at the first network failure (the rest wait for the next try). */
    function flush(): Promise<void> {
      ensureLoaded()
      if (flushing) {
        return flushing
      }
      flushing = (async () => {
        if (!ops.value.length) {
          return
        }
        // Without a session (e.g. it expired while offline) the writes would be refused and lost: wait for sign-in.
        const { data } = await supabase.auth.getSession()
        if (!data.session || data.session.user.id !== loadedFor) {
          return
        }
        syncing.value = true
        let done = 0
        let skipped = 0
        let failed = 0
        while (ops.value.length) {
          const op = ops.value[0]!
          const outcome = await config.run(supabase, op)
          if (outcome === 'network') {
            break
          }
          ops.value = ops.value.slice(1)
          persist()
          if (outcome === 'done') {
            done++
          } else if (outcome === 'skipped') {
            skipped++
          } else {
            failed++
          }
        }
        syncing.value = false
        const message = config.summary(done, skipped, failed)
        if (message) {
          if (failed > 0) {
            toast.warning(message)
          } else {
            toast(message)
          }
        }
        if (done + skipped + failed > 0) {
          for (const listener of flushedListeners) {
            listener()
          }
        }
      })().finally(() => {
        flushing = null
      })
      return flushing
    }

    /** Called after queued changes were sent (pages reload their data to match the server). Returns an unsubscribe. */
    function onFlushed(listener: () => void) {
      flushedListeners.add(listener)
      return () => {
        flushedListeners.delete(listener)
      }
    }

    /** Once per app (plugin): send when the user is known, the connection returns, or the app comes back. */
    function startAutoFlush() {
      if (autoFlushStarted) {
        return
      }
      autoFlushStarted = true
      watch(userId, () => {
        void flush()
      }, { immediate: true })
      window.addEventListener('online', () => void flush())
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void flush()
        }
      })
      // Weak signal: `online` may never fire, so keep trying while something is waiting.
      setInterval(() => {
        if (ops.value.length && navigator.onLine) {
          void flush()
        }
      }, RETRY_MS)
    }

    ensureLoaded()

    return {
      /** Queued changes (read-only), e.g. to show queued completions on screen. */
      queued: computed(() => ops.value),
      /** Changes waiting to be sent, as counted for the user. */
      pendingCount: computed(() => (config.count ? config.count(ops.value) : ops.value.length)),
      hasPending: computed(() => ops.value.length > 0),
      syncing: readonly(syncing),
      send,
      queue,
      cancel,
      flush,
      onFlushed,
      startAutoFlush,
    }
  }
}
