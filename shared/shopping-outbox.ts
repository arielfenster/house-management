import * as v from 'valibot'

/**
 * Offline shopping (PWA-007, D37): item changes that could not reach the server are kept, in order, in an outbox on
 * the device and sent when the connection is back. Sections are not changed offline.
 *
 * Conflict policy (user decision, D37): a delete wins — an item that is gone on the server (someone ticked it off)
 * stays gone, and a rename or move of it is skipped. Adds always go through (into the top area if their section was
 * deleted meanwhile). Otherwise the last change to arrive wins (last-write-wins per row, as online).
 */

const itemRowSchema = v.object({
  id: v.string(),
  sectionId: v.nullable(v.string()),
  name: v.string(),
  position: v.number(),
})

export const shoppingOpSchema = v.variant('type', [
  /** Add (or Undo-restore) items, with ids made on the device. */
  v.object({
    type: v.literal('insert'),
    listId: v.string(),
    householdId: v.string(),
    items: v.array(itemRowSchema),
  }),
  /** Tick off / delete. */
  v.object({
    type: v.literal('delete'),
    id: v.string(),
  }),
  v.object({
    type: v.literal('rename'),
    id: v.string(),
    name: v.string(),
  }),
  /** Position change; `sectionId` only for the moved row (other rows of a renumbered group keep theirs). */
  v.object({
    type: v.literal('position'),
    id: v.string(),
    position: v.number(),
    sectionId: v.optional(v.nullable(v.string())),
  }),
])

export type ShoppingOp = v.InferOutput<typeof shoppingOpSchema>

export const shoppingOutboxSchema = v.array(shoppingOpSchema)

export const shoppingSnapshotSchema = v.object({
  listId: v.string(),
  sections: v.array(v.object({
    id: v.string(),
    name: v.string(),
    position: v.number(),
  })),
  items: v.array(itemRowSchema),
})

export type ShoppingSnapshot = v.InferOutput<typeof shoppingSnapshotSchema>

/**
 * How one write ended:
 * - done: applied (or already applied: a repeated insert of the same ids)
 * - skipped: the item is gone on the server, so the change no longer applies (delete wins)
 * - network: the server could not be reached; keep the change and try again later
 * - failed: the server refused it for another reason; dropped, with a notice
 */
export type OpOutcome = 'done' | 'skipped' | 'network' | 'failed'

/** The parts of a supabase-js error result that decide the outcome. */
export interface WriteResult {
  status: number
  error: { code?: string } | null
  /** Rows the write matched, when it selects them back (rename/position). */
  rowCount?: number
}

const UNIQUE_VIOLATION = '23505'
const FOREIGN_KEY_VIOLATION = '23503'

/** True when an insert or move failed only because its section no longer exists. */
export function isMissingSection(result: WriteResult): boolean {
  return result.error?.code === FOREIGN_KEY_VIOLATION
}

export function classifyWrite(op: ShoppingOp, result: WriteResult): OpOutcome {
  if (result.error) {
    if (result.status === 0) {
      return 'network'
    }
    // An insert that reached the server before the connection dropped is already there.
    if (op.type === 'insert' && result.error.code === UNIQUE_VIOLATION) {
      return 'done'
    }
    return 'failed'
  }
  // Deleting an item that is already gone is fine; renaming or moving one is not (delete wins).
  if ((op.type === 'rename' || op.type === 'position') && result.rowCount === 0) {
    return 'skipped'
  }
  return 'done'
}

/** Toast text after sending queued changes, or null when there is nothing worth saying. */
export function syncSummary(done: number, skipped: number, failed: number): string | null {
  if (done + skipped + failed === 0) {
    return null
  }
  const parts: string[] = []
  if (done > 0) {
    parts.push(`Synced ${done} offline ${done === 1 ? 'change' : 'changes'}`)
  }
  if (skipped > 0) {
    parts.push(`${skipped} skipped (already removed from the list)`)
  }
  if (failed > 0) {
    parts.push(`${failed} could not be saved`)
  }
  const text = parts.join(' · ')
  return `${done > 0 ? text : `Offline changes: ${text}`}.`
}

/** Number of items a queue touches, for the "waiting to sync" line. */
export function pendingChangeCount(ops: ShoppingOp[]): number {
  return ops.reduce((n, op) => n + (op.type === 'insert' ? op.items.length : 1), 0)
}
