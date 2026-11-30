import * as v from 'valibot'
import type { OpOutcome } from './outbox'
import { RECURRENCE_UNITS } from './recurrence'

/**
 * Offline task completion (PWA-008, D37): completions made offline are queued on the device and sent through the
 * usual POST /api/tasks/:id/complete when the connection is back. Only completing works offline; adding, editing,
 * deleting, Undo of a sent completion and reopening need the connection.
 *
 * Conflict policy (same rule as shopping, D37): the first change wins. The request carries the due date the user saw;
 * if someone else completed the task or changed its due date meanwhile (409), or deleted it (404), the queued
 * completion is skipped. The completion is recorded when it reaches the server (its day decides a repeating task's
 * next due date), normally moments after the connection returns.
 */

export const taskCompletionOpSchema = v.object({
  taskId: v.string(),
  /** The due date shown when it was ticked (the server's stale check). */
  expectedDueDate: v.nullable(v.string()),
  /** When it was ticked (ISO instant). */
  queuedAt: v.string(),
  /** A one-time task: completing deletes it (D40), so "already gone" (404) means done. */
  oneTime: v.optional(v.boolean()),
})

export type TaskCompletionOp = v.InferOutput<typeof taskCompletionOpSchema>

export const taskOutboxSchema = v.array(taskCompletionOpSchema)

const taskItemSchema = v.object({
  id: v.string(),
  title: v.string(),
  description: v.nullable(v.string()),
  kind: v.picklist(['one_time', 'recurring']),
  dueDate: v.nullable(v.string()),
  // Added by FB-006: copies saved before it have no such field (read as null).
  dueTime: v.optional(v.nullable(v.string()), null),
  recurrenceUnit: v.nullable(v.picklist(RECURRENCE_UNITS)),
  recurrenceInterval: v.nullable(v.number()),
  categoryId: v.nullable(v.string()),
  categoryName: v.nullable(v.string()),
  roomId: v.nullable(v.string()),
  roomName: v.nullable(v.string()),
  assignedTo: v.nullable(v.string()),
  remindDaysBefore: v.nullable(v.number()),
  remindHoursBefore: v.optional(v.nullable(v.number()), null),
  visibility: v.picklist(['private', 'shared']),
  createdBy: v.nullable(v.string()),
  lastCompletedAt: v.nullable(v.string()),
  completedAt: v.nullable(v.string()),
  createdAt: v.string(),
})

/** Open tasks as last shown, plus the household timezone ("today" offline). */
export const tasksSnapshotSchema = v.object({
  timezone: v.string(),
  tasks: v.array(taskItemSchema),
})

/**
 * Outcome of a completion request from its HTTP status (undefined = no response at all). 401 is kept for later:
 * the session expired while offline and the queue waits for sign-in instead of losing the completion.
 */
export function classifyCompletion(status: number | undefined, oneTime = false): OpOutcome {
  if (status === undefined || status === 0 || status === 401) {
    return 'network'
  }
  if (status >= 200 && status < 300) {
    return 'done'
  }
  // One-time tasks are deleted when completed (D40): gone is what we wanted, whether our own earlier attempt
  // (response lost) or someone else did it.
  if (oneTime && status === 404) {
    return 'done'
  }
  if (status === 404 || status === 409) {
    return 'skipped'
  }
  return 'failed'
}

/** The latest completion row of a task, as read back after a 409. */
export interface LatestCompletion {
  completedBy: string | null
  dueDateAtCompletion: string | null
  completedAt: string
}

/** Server time (completed_at) vs. the device clock (queuedAt): tolerate this much skew. */
const CLOCK_SKEW_MS = 60 * 60 * 1000

/**
 * After a 409, was the task completed by this very queued completion? A request can reach the server while its
 * response is lost (the connection dropped mid-request), and the retry then finds the task already completed. It is
 * ours if the latest completion is by this user, for the due date we saw, and not older than when we queued it.
 */
export function isOwnCompletion(latest: LatestCompletion | null, op: TaskCompletionOp, userId: string): boolean {
  return latest !== null
    && latest.completedBy === userId
    && latest.dueDateAtCompletion === op.expectedDueDate
    && Date.parse(latest.completedAt) >= Date.parse(op.queuedAt) - CLOCK_SKEW_MS
}

/** Toast text after sending queued completions, or null when there is nothing worth saying. */
export function completionSyncSummary(done: number, skipped: number, failed: number): string | null {
  if (done + skipped + failed === 0) {
    return null
  }
  const parts: string[] = []
  if (done > 0) {
    parts.push(`Synced ${done} offline ${done === 1 ? 'completion' : 'completions'}`)
  }
  if (skipped > 0) {
    parts.push(`${skipped} skipped (someone else updated ${skipped === 1 ? 'the task' : 'those tasks'} first)`)
  }
  if (failed > 0) {
    parts.push(`${failed} could not be saved`)
  }
  const text = parts.join(' · ')
  return `${done > 0 ? text : `Offline completions: ${text}`}.`
}
