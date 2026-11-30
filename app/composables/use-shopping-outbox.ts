import { toast } from 'vue-sonner'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/types/database.types'
import {
  classifyWrite,
  isMissingSection,
  pendingChangeCount,
  shoppingOutboxSchema,
  syncSummary,
  type OpOutcome,
  type ShoppingOp,
} from '#shared/shopping-outbox'

// Offline shopping outbox (PWA-007, D37; rules in shared/shopping-outbox.ts). One queue per signed-in user, kept in
// localStorage so it survives closing the app. Client only. Module-level state: the queue outlives the shopping page,
// and is sent from any page when the connection comes back (pwa plugin `shopping-outbox.client.ts`).

const ops = ref<ShoppingOp[]>([])
const syncing = ref(false)
let loadedFor: string | null = null
let flushing: Promise<void> | null = null
const flushedListeners = new Set<() => void>()

const RETRY_MS = 30_000

/** Runs one change against the database and says how it ended. Also used online, so both paths share the rules. */
async function runOp(supabase: SupabaseClient<Database>, op: ShoppingOp): Promise<OpOutcome> {
  switch (op.type) {
    case 'insert': {
      const rows = (sectionless: boolean) => op.items.map(item => ({
        id: item.id,
        list_id: op.listId,
        household_id: op.householdId,
        section_id: sectionless ? null : item.sectionId,
        name: item.name,
        position: item.position,
      }))
      let result = await supabase.from('shopping_items').insert(rows(false))
      if (isMissingSection(result)) {
        // Its section was deleted meanwhile: the items still go on the list, in the top area.
        result = await supabase.from('shopping_items').insert(rows(true))
      }
      return classifyWrite(op, result)
    }
    case 'delete': {
      const result = await supabase.from('shopping_items').delete().eq('id', op.id)
      return classifyWrite(op, result)
    }
    case 'rename': {
      const result = await supabase.from('shopping_items').update({ name: op.name }).eq('id', op.id).select('id')
      return classifyWrite(op, {
        ...result,
        rowCount: result.data?.length,
      })
    }
    case 'position': {
      const fields = op.sectionId === undefined
        ? { position: op.position }
        : {
            position: op.position,
            section_id: op.sectionId,
          }
      let result = await supabase.from('shopping_items').update(fields).eq('id', op.id).select('id')
      if (isMissingSection(result)) {
        result = await supabase.from('shopping_items').update({
          position: op.position,
          section_id: null,
        }).eq('id', op.id).select('id')
      }
      return classifyWrite(op, {
        ...result,
        rowCount: result.data?.length,
      })
    }
  }
}

export function useShoppingOutbox() {
  const supabase = useSupabaseClient()
  const { membership } = useMembership()
  const userId = computed(() => membership.value?.userId ?? null)

  function ensureLoaded() {
    const id = userId.value
    if (!id || loadedFor === id) {
      return
    }
    loadedFor = id
    ops.value = readOffline(OFFLINE_KEYS.shoppingOutbox(id), shoppingOutboxSchema) ?? []
  }

  function persist() {
    if (!loadedFor) {
      return
    }
    if (ops.value.length) {
      writeOffline(OFFLINE_KEYS.shoppingOutbox(loadedFor), ops.value)
    } else {
      removeOffline(OFFLINE_KEYS.shoppingOutbox(loadedFor))
    }
  }

  function enqueue(op: ShoppingOp) {
    ensureLoaded()
    ops.value = [...ops.value, op]
    persist()
  }

  /**
   * Sends a change now, or queues it: while offline, while earlier changes are still queued (order matters), or when
   * the request fails for lack of network. 'queued' counts as success for the caller (the change stays on screen).
   */
  async function send(op: ShoppingOp): Promise<OpOutcome | 'queued'> {
    ensureLoaded()
    if (ops.value.length > 0 || !navigator.onLine) {
      enqueue(op)
      void flush()
      return 'queued'
    }
    const outcome = await runOp(supabase, op)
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
        const outcome = await runOp(supabase, op)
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
      const message = syncSummary(done, skipped, failed)
      if (message) {
        if (failed > 0) {
          toast.warning(message)
        } else {
          toast(message)
        }
        for (const listener of flushedListeners) {
          listener()
        }
      }
    })().finally(() => {
      flushing = null
    })
    return flushing
  }

  /** Called after queued changes were sent (the shopping page reloads the list to match the server). */
  function onFlushed(listener: () => void) {
    flushedListeners.add(listener)
    return () => flushedListeners.delete(listener)
  }

  /** Started once by the plugin: send whenever the user is known, the connection returns, or the app comes back. */
  function startAutoFlush() {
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
    /** Changes waiting to be sent (per item). */
    pendingCount: computed(() => pendingChangeCount(ops.value)),
    hasPending: computed(() => ops.value.length > 0),
    syncing: readonly(syncing),
    send,
    flush,
    onFlushed,
    startAutoFlush,
  }
}
