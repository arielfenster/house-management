/**
 * Multi-select edit (FB-005, D41): one change applied to several tasks, with one Undo. Undo puts each task's own
 * previous value back; tasks that shared a value are restored together (one update per distinct value).
 */

/** Fields a multi-select edit can set, and their database columns. */
export const BULK_COLUMNS = {
  assignedTo: 'assigned_to',
  categoryId: 'category_id',
  roomId: 'room_id',
  dueDate: 'due_date',
} as const

export type BulkField = keyof typeof BULK_COLUMNS

export interface UndoGroup {
  value: string | null
  ids: string[]
}

/** Previous values grouped by value, in first-seen order. */
export function undoGroups(previous: readonly { id: string, value: string | null }[]): UndoGroup[] {
  const groups = new Map<string | null, string[]>()
  for (const { id, value } of previous) {
    groups.set(value, [...(groups.get(value) ?? []), id])
  }
  return [...groups].map(([value, ids]) => ({
    value,
    ids,
  }))
}

/** "1 task" / "3 tasks". */
export function taskCount(n: number): string {
  return n === 1 ? '1 task' : `${n} tasks`
}

export interface AssignableTask {
  id: string
  visibility: 'private' | 'shared'
  createdBy: string | null
}

/**
 * Bulk "Assign to" (FB-015, D8): a private task can only be unassigned or assigned to its creator, so the tasks that
 * would break that rule are left out (and counted) instead of failing the whole update.
 */
export function assignableIds(tasks: readonly AssignableTask[], assignee: string | null): {
  ids: string[]
  skipped: number
} {
  const ids = tasks
    .filter(task => task.visibility === 'shared' || assignee === null || assignee === task.createdBy)
    .map(task => task.id)
  return {
    ids,
    skipped: tasks.length - ids.length,
  }
}
