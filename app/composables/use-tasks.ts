import { useEventListener, useIntervalFn, useNow, useOnline } from '@vueuse/core'
import type { Database } from '~~/types/database.types'
import { toast } from 'vue-sonner'
import { API_ROUTES } from '#shared/routes'
import { isRecurrenceUnit, localToday, nextDueDate, type RecurrenceUnit } from '#shared/recurrence'
import { dueLabel, sortTasks } from '#shared/task-list'
import { taskErrorMessage, type QuickAddTaskInput, type TaskFormColumns } from '#shared/validation/task'
import { tasksSnapshotSchema, type TaskCompletionOp } from '#shared/task-outbox'
import { normalizeTime } from '#shared/reminders'
import { BULK_COLUMNS, assignableIds, taskCount, undoGroups, type BulkField } from '#shared/task-bulk'

/** A row of the task list (open tasks only; completed one-time tasks are deleted, D40). */
export interface TaskListItem {
  id: string
  title: string
  description: string | null
  kind: 'one_time' | 'recurring'
  dueDate: string | null
  /** Optional due time, `HH:MM` household-local (FB-006). */
  dueTime: string | null
  recurrenceUnit: RecurrenceUnit | null
  recurrenceInterval: number | null
  categoryId: string | null
  categoryName: string | null
  roomId: string | null
  roomName: string | null
  assignedTo: string | null
  /** Per-task reminder override in days (recurring tasks); null = the member's default (NOTIF-005). */
  remindDaysBefore: number | null
  /** Hour-based reminder override (needs a due time, FB-006). */
  remindHoursBefore: number | null
  visibility: 'private' | 'shared'
  createdBy: string | null
  lastCompletedAt: string | null
  /** One-time tasks only: when it was completed (null = open). */
  completedAt: string | null
  createdAt: string
  /** Optimistic row not yet saved (quick add). */
  pending?: boolean
}

interface CompleteResponse {
  /** Null for one-time tasks (deleted, D40). */
  completionId: string | null
  dueDate: string | null
  completedAt: string | null
  lastCompletedAt: string | null
}

const UNDO_TOAST_MS = 8000
const NEEDS_CONNECTION = 'You’re offline. Only completing tasks works offline.'

/** Save errors from the database's own rules (assignee trigger, D8 check, visibility trigger) in plain words. */
function saveErrorMessage(error: { message: string } | null): string {
  const message = error?.message ?? ''
  if (message === 'assignee_not_member') {
    return 'That person is no longer in the household.'
  }
  if (message.includes('tasks_private_assignment')) {
    return 'A private task can only be assigned to you.'
  }
  if (message === 'only_creator_can_change_visibility') {
    return 'Only the person who created this task can make it private or shared.'
  }
  return 'Could not save the task. Please try again.'
}

type TaskUpdate = Database['public']['Tables']['tasks']['Update']

/** The typed update for one multi-select field (FB-005). */
function bulkUpdate(field: BulkField, value: string | null): TaskUpdate {
  const update: TaskUpdate = {}
  update[BULK_COLUMNS[field]] = value
  return update
}

const TASK_COLUMNS = 'id, title, description, kind, due_date, due_time, recurrence_unit, recurrence_interval, assigned_to, remind_days_before, remind_hours_before, visibility, created_by, category_id, room_id, last_completed_at, completed_at, created_at, task_categories(name), rooms(name)'

interface TaskRow {
  id: string
  title: string
  description: string | null
  kind: string
  due_date: string | null
  due_time: string | null
  recurrence_unit: string | null
  recurrence_interval: number | null
  assigned_to: string | null
  remind_days_before: number | null
  remind_hours_before: number | null
  visibility: string
  created_by: string | null
  category_id: string | null
  room_id: string | null
  last_completed_at: string | null
  completed_at: string | null
  created_at: string
  task_categories: { name: string } | null
  rooms: { name: string } | null
}

function toItem(row: TaskRow): TaskListItem {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    kind: row.kind === 'recurring' ? 'recurring' : 'one_time',
    dueDate: row.due_date,
    dueTime: normalizeTime(row.due_time),
    recurrenceUnit: isRecurrenceUnit(row.recurrence_unit) ? row.recurrence_unit : null,
    recurrenceInterval: row.recurrence_interval,
    categoryId: row.category_id,
    categoryName: row.task_categories?.name ?? null,
    roomId: row.room_id,
    roomName: row.rooms?.name ?? null,
    // Private tasks are assigned to their creator (FB-016); one saved unassigned before that is shown so too.
    assignedTo: row.visibility === 'private' ? row.created_by : row.assigned_to,
    remindDaysBefore: row.remind_days_before,
    remindHoursBefore: row.remind_hours_before,
    visibility: row.visibility === 'private' ? 'private' : 'shared',
    createdBy: row.created_by,
    lastCompletedAt: row.last_completed_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  }
}

/** Error code from a failed $fetch to our API (statusMessage carries the stable code, e.g. `stale_due_date`). */
function apiErrorCode(error: unknown): string | undefined {
  const e = error as { data?: { statusMessage?: string }, statusMessage?: string } | null
  return e?.data?.statusMessage ?? e?.statusMessage
}

/**
 * The household's open tasks, sorted (overdue → soonest → undated), with quick add and one-tap completion.
 * There is no Done tab (FB-004, D40): completing a one-time task deletes it.
 * Reads and writes go straight to Supabase under RLS; completion goes through POST /api/tasks/:id/complete
 * (next due date in the household timezone). Updates are optimistic and rolled back on failure.
 *
 * Offline (PWA-008, D37): the open tasks and the household timezone are saved on the device and shown from there when
 * the server cannot be reached (also when the app starts offline). Completing works offline — it is queued
 * (use-task-outbox.ts) and sent when back online; other changes say they need the connection.
 */
export function useTasks() {
  const supabase = useSupabaseClient()
  const { membership } = useMembership()
  const { data: household } = useCurrentHousehold()
  const householdId = computed(() => membership.value?.householdId ?? null)
  const userId = computed(() => membership.value?.userId ?? null)
  const outbox = useTaskOutbox()

  // Offline: the browser says so, or the last load could not reach the server (weak signal often looks "online").
  const online = useOnline()
  const unreachable = ref(false)
  const offline = computed(() => !online.value || unreachable.value)

  function snapshotKey(): string | null {
    return userId.value && householdId.value ? OFFLINE_KEYS.tasks(userId.value, householdId.value) : null
  }

  function savedSnapshot() {
    const key = import.meta.client ? snapshotKey() : null
    return key ? readOffline(key, tasksSnapshotSchema) : null
  }

  // The household (and its timezone) is not loaded offline: use the timezone saved with the tasks.
  const timezone = computed(() => household.value?.timezone ?? savedSnapshot()?.timezone ?? 'UTC')

  // "Today" in the household timezone; re-evaluated every minute so labels roll over at midnight.
  const now = useNow({ scheduler: tick => useIntervalFn(tick, 60_000) })
  const today = computed(() => localToday(timezone.value, now.value))

  const { data, pending, error, refresh } = useAsyncData(
    'tasks',
    async (): Promise<TaskListItem[]> => {
      if (!householdId.value) {
        return []
      }
      const result = await supabase
        .from('tasks')
        .select(TASK_COLUMNS)
        .eq('household_id', householdId.value)
        .is('completed_at', null)
      if (result.error) {
        if (isNetworkFailure(result)) {
          // Keep showing what we have, or the copy saved on this device; with nothing to show, report the error.
          unreachable.value = true
          const current = data.value.length ? data.value : savedSnapshot()?.tasks
          if (current) {
            return current
          }
        }
        throw createError({ statusCode: 500, statusMessage: 'Could not load tasks.' })
      }
      unreachable.value = false
      // Completions queued offline are not on the server yet: keep the screen; it reloads once they are sent.
      if (outbox.hasPending.value && data.value.length) {
        return data.value
      }
      return result.data.map(toItem)
    },
    {
      watch: [householdId],
      // Starting without a server render (offline shell): the copy saved on this device, if any.
      default: () => savedSnapshot()?.tasks ?? [],
    },
  )

  // Deletes wait for the undo window (see deleteTask); their rows stay hidden meanwhile, even across refreshes.
  const pendingDeletes = new Map<string, ReturnType<typeof setTimeout>>()
  const hiddenIds = ref(new Set<string>())

  // Quick-add rows waiting for the insert. Kept apart from `data` so a list fetch that lands meanwhile
  // (e.g. the first load right after navigating here) cannot wipe them.
  const pendingAdds = ref<TaskListItem[]>([])

  const tasks = computed(() => sortTasks([
    ...data.value.filter(t => !hiddenIds.value.has(t.id)),
    ...pendingAdds.value,
  ]))

  if (import.meta.client) {
    // Keep the device copy current (PWA-008): open tasks as shown, with the household timezone once it is known.
    watch([() => data.value, () => household.value?.timezone], () => {
      const key = snapshotKey()
      if (!key || pending.value && !data.value.length) {
        return
      }
      writeOffline(key, {
        timezone: timezone.value,
        tasks: data.value,
      })
    })
    // Queued completions were sent: show the server's list (skipped ones come back as they are on the server).
    onBeforeUnmount(outbox.onFlushed(() => {
      void refresh()
    }))
    // Connection back: reload (queued completions are sent by the outbox plugin; the fetch waits for them).
    watch(online, (isOnline) => {
      if (isOnline) {
        void refresh()
      }
    })

    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        // The other member may have changed things: refresh when the app comes back to the foreground.
        void refresh()
      } else {
        // Leaving the app ends the undo window: delete / complete now rather than risk the request never being sent.
        flushDeletes()
      }
    })
  }

  function replace(id: string, next: TaskListItem | null) {
    const rest = data.value.filter(t => t.id !== id)
    data.value = next ? [...rest, next] : rest
  }

  /** Quick add: a shared one-time task with just a title (features/TASKS.md §5). */
  async function quickAdd(input: QuickAddTaskInput): Promise<boolean> {
    if (!householdId.value) {
      return false
    }
    if (offline.value) {
      toast(NEEDS_CONNECTION)
      return false
    }
    const tempId = `temp-${crypto.randomUUID()}`
    pendingAdds.value = [...pendingAdds.value, {
      id: tempId,
      title: input.title,
      description: null,
      kind: 'one_time',
      dueDate: null,
      dueTime: null,
      recurrenceUnit: null,
      recurrenceInterval: null,
      categoryId: null,
      categoryName: null,
      roomId: null,
      roomName: null,
      assignedTo: null,
      remindDaysBefore: null,
      remindHoursBefore: null,
      visibility: 'shared',
      createdBy: null,
      lastCompletedAt: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
      pending: true,
    }]
    const { data: row, error: insertError } = await supabase
      .from('tasks')
      .insert({ household_id: householdId.value, title: input.title, kind: 'one_time' })
      .select(TASK_COLUMNS)
      .single()
    pendingAdds.value = pendingAdds.value.filter(t => t.id !== tempId)
    if (insertError || !row) {
      toast.error('Could not add the task. Please try again.')
      return false
    }
    // Saved: show the real row (whatever happened to the list meanwhile).
    replace(row.id, toItem(row))
    return true
  }

  /** Undo a repeating task's completion (restores the previous due date and "Last done"). */
  async function undo(before: TaskListItem, completionId: string | null) {
    const { data: restored, error: undoError } = await supabase
      .rpc('uncomplete_task', { p_task_id: before.id, p_completion_id: completionId ?? undefined })
      .single()
    if (undoError || !restored) {
      toast.error(taskErrorMessage(undoError?.message))
      await refresh()
      return
    }
    replace(before.id, {
      ...before,
      dueDate: restored.due_date,
      lastCompletedAt: restored.last_completed_at,
      completedAt: null,
    })
  }

  /**
   * One tap. One-time tasks are deleted when completed (FB-004, D40): the row leaves at once and the completion is
   * sent when the undo window ends, like Delete. Repeating tasks move to their next due date at once; Undo restores it.
   */
  async function complete(task: TaskListItem) {
    if (task.pending) {
      return
    }
    const before = { ...task }
    const op: TaskCompletionOp = {
      taskId: task.id,
      expectedDueDate: task.dueDate,
      queuedAt: new Date().toISOString(),
      oneTime: task.kind === 'one_time',
    }
    if (task.kind === 'one_time') {
      completeOneTime(before, op)
      return
    }
    // Optimistic: same rule as the server (completion day in the household timezone + interval).
    if (task.recurrenceUnit && task.recurrenceInterval) {
      replace(task.id, {
        ...task,
        dueDate: nextDueDate(today.value, task.recurrenceUnit, task.recurrenceInterval),
        lastCompletedAt: new Date().toISOString(),
      })
    }
    // Offline, or earlier completions still queued (order matters): queue it.
    if (offline.value || outbox.hasPending.value) {
      completeOffline(before, op)
      return
    }

    let result: CompleteResponse
    try {
      result = await $fetch<CompleteResponse>(API_ROUTES.completeTask(task.id), {
        method: 'POST',
        body: { expectedDueDate: task.dueDate },
      })
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status
      if (status === undefined) {
        // No response: the connection dropped. Keep the completion and send it later.
        unreachable.value = true
        completeOffline(before, op)
        return
      }
      const code = apiErrorCode(err)
      replace(task.id, before)
      toast.error(taskErrorMessage(code))
      if (code === 'stale_due_date' || code === 'already_completed' || code === 'task_not_found') {
        await refresh()
      }
      return
    }

    replace(task.id, {
      ...before,
      dueDate: result.dueDate,
      lastCompletedAt: result.lastCompletedAt,
    })
    const next = dueLabel(result.dueDate, today.value)
    const message = next ? `“${task.title}” is next ${next.description.replace(/^Due /, 'due ')}` : `Completed “${task.title}”`
    toast.success(message, {
      // Long enough to notice a mis-tap and undo it.
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          void undo(before, result.completionId)
        },
      },
    })
  }

  // One-time completions waiting for their undo window to end (like deletes); the rows stay hidden meanwhile.
  const pendingCompletes = new Map<string, { timer: ReturnType<typeof setTimeout>, before: TaskListItem, op: TaskCompletionOp }>()

  function unhide(id: string) {
    const next = new Set(hiddenIds.value)
    next.delete(id)
    hiddenIds.value = next
  }

  function completeOneTime(before: TaskListItem, op: TaskCompletionOp) {
    // Offline (or earlier completions queued): nothing to wait for, queue it now; Undo takes it back out.
    if (offline.value || outbox.hasPending.value) {
      replace(before.id, null)
      completeOffline(before, op)
      return
    }
    hiddenIds.value = new Set([...hiddenIds.value, before.id])
    pendingCompletes.set(before.id, {
      timer: setTimeout(() => void sendOneTime(before.id), UNDO_TOAST_MS),
      before,
      op,
    })
    toast.success(`Completed “${before.title}”`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          const entry = pendingCompletes.get(before.id)
          if (entry) {
            clearTimeout(entry.timer)
            pendingCompletes.delete(before.id)
            unhide(before.id)
          }
        },
      },
    })
  }

  /** The undo window ended: complete (= delete) it on the server, or queue it if the connection is gone. */
  async function sendOneTime(id: string) {
    const entry = pendingCompletes.get(id)
    if (!entry) {
      return
    }
    pendingCompletes.delete(id)
    const outcome = await outbox.send(entry.op)
    if (outcome === 'failed') {
      unhide(id)
      toast.error(`Could not complete “${entry.before.title}”. Please try again.`)
      return
    }
    if (entry.before.kind === 'one_time') {
      replace(id, null)
    }
    unhide(id)
    if (outcome === 'skipped' || entry.before.kind === 'recurring') {
      // A repeating task (bulk complete) shows its next due date; or someone else was first: the server's list.
      void refresh()
    }
  }

  /**
   * A completion made offline (PWA-008): already shown optimistically, queued to be sent later. Undo takes it back
   * out of the queue while it has not been sent.
   */
  function completeOffline(before: TaskListItem, op: TaskCompletionOp) {
    outbox.queue(op)
    toast.success(`Completed “${before.title}” · will sync when you’re back online`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          if (outbox.cancel(queued => queued.taskId === op.taskId && queued.queuedAt === op.queuedAt)) {
            replace(before.id, before)
          } else {
            toast('Already synced; it can no longer be undone.')
          }
        },
      },
    })
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Multi-select edit (FB-005, D41): one action for several tasks, one toast with Undo.
  // ---------------------------------------------------------------------------------------------------------------

  function selectedTasks(ids: readonly string[]): TaskListItem[] {
    const wanted = new Set(ids)
    return data.value.filter(t => wanted.has(t.id))
  }

  /**
   * Completes several tasks. Online: they leave the list at once and are sent when the undo window ends (one-time
   * tasks are deleted, repeating ones move on). Offline: queued at once, as for a single task.
   */
  function completeMany(ids: readonly string[]) {
    const chosen = selectedTasks(ids)
    if (!chosen.length) {
      return
    }
    const queuedAt = new Date().toISOString()
    const entries = chosen.map(task => ({
      before: { ...task },
      op: {
        taskId: task.id,
        expectedDueDate: task.dueDate,
        queuedAt,
        oneTime: task.kind === 'one_time',
      } satisfies TaskCompletionOp,
    }))
    if (offline.value || outbox.hasPending.value) {
      for (const { before, op } of entries) {
        outbox.queue(op)
        if (before.kind === 'recurring' && before.recurrenceUnit && before.recurrenceInterval) {
          replace(before.id, {
            ...before,
            dueDate: nextDueDate(today.value, before.recurrenceUnit, before.recurrenceInterval),
            lastCompletedAt: queuedAt,
          })
        } else {
          replace(before.id, null)
        }
      }
      toast.success(`Completed ${taskCount(entries.length)} · will sync when you’re back online`, {
        duration: UNDO_TOAST_MS,
        action: {
          label: 'Undo',
          onClick: () => {
            for (const { before, op } of entries) {
              if (outbox.cancel(queued => queued.taskId === op.taskId && queued.queuedAt === op.queuedAt)) {
                replace(before.id, before)
              }
            }
          },
        },
      })
      return
    }
    hiddenIds.value = new Set([...hiddenIds.value, ...chosen.map(t => t.id)])
    const timer = setTimeout(() => {
      for (const { before } of entries) {
        void sendOneTime(before.id)
      }
    }, UNDO_TOAST_MS)
    for (const entry of entries) {
      pendingCompletes.set(entry.before.id, {
        timer,
        ...entry,
      })
    }
    toast.success(`Completed ${taskCount(entries.length)}`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          clearTimeout(timer)
          for (const { before } of entries) {
            pendingCompletes.delete(before.id)
            unhide(before.id)
          }
        },
      },
    })
  }

  /** Deletes several tasks, with one Undo (the deletes run when the window ends, like a single Delete). */
  function deleteMany(ids: readonly string[]) {
    if (offline.value) {
      toast(NEEDS_CONNECTION)
      return
    }
    const chosen = selectedTasks(ids)
    if (!chosen.length) {
      return
    }
    hiddenIds.value = new Set([...hiddenIds.value, ...chosen.map(t => t.id)])
    const timer = setTimeout(() => {
      for (const task of chosen) {
        void deleteNow(task.id)
      }
    }, UNDO_TOAST_MS)
    for (const task of chosen) {
      pendingDeletes.set(task.id, timer)
    }
    toast(`Deleted ${taskCount(chosen.length)}`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          clearTimeout(timer)
          for (const task of chosen) {
            pendingDeletes.delete(task.id)
            unhide(task.id)
          }
        },
      },
    })
  }

  /** Writes one field to several tasks (one statement under RLS) and shows the saved rows. */
  async function writeField(ids: readonly string[], field: BulkField, value: string | null): Promise<boolean> {
    const { data: rows, error: updateError } = await supabase
      .from('tasks')
      .update(bulkUpdate(field, value))
      .in('id', [...ids])
      .select(TASK_COLUMNS)
    if (updateError) {
      return false
    }
    for (const row of rows) {
      replace(row.id, toItem(row))
    }
    return true
  }

  /**
   * Sets assignee, category, room or due date on several tasks, then offers Undo (each task gets its own previous
   * value back). Resolves to false if nothing was changed.
   */
  async function updateMany(ids: readonly string[], field: BulkField, value: string | null, description: string): Promise<boolean> {
    if (offline.value) {
      toast(NEEDS_CONNECTION)
      return false
    }
    const selected = selectedTasks(ids)
    // Bulk "Assign to" leaves out private tasks: they stay assigned to their creator (FB-016).
    const { ids: allowed, skipped } = field === 'assignedTo'
      ? assignableIds(selected)
      : {
          ids: selected.map(t => t.id),
          skipped: 0,
        }
    const chosen = selected.filter(t => allowed.includes(t.id))
    if (!chosen.length) {
      if (skipped) {
        toast('Private tasks stay assigned to you.')
      }
      return false
    }
    const previous = undoGroups(chosen.map(task => ({
      id: task.id,
      value: task[field],
    })))
    if (!(await writeField(chosen.map(t => t.id), field, value))) {
      toast.error(`Could not update ${taskCount(chosen.length)}. Please try again.`)
      await refresh()
      return false
    }
    const skippedNote = skipped ? ` · ${taskCount(skipped)} kept (private)` : ''
    toast.success(`${description} for ${taskCount(chosen.length)}${skippedNote}`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: async () => {
          const results = await Promise.all(previous.map(group => writeField(group.ids, field, group.value)))
          if (results.some(ok => !ok)) {
            toast.error('Could not undo every change.')
            await refresh()
          }
        },
      },
    })
    return true
  }

  /** Create (no id) or update a task from the form (TASKS-007). New tasks are shared (D15). */
  async function saveTask(id: string | null, columns: TaskFormColumns): Promise<string | null> {
    if (!householdId.value) {
      return null
    }
    if (offline.value) {
      return NEEDS_CONNECTION
    }
    const query = id
      ? supabase.from('tasks').update(columns).eq('id', id)
      : supabase.from('tasks').insert({ ...columns, household_id: householdId.value })
    const { data: row, error: saveError } = await query.select(TASK_COLUMNS).single()
    if (saveError || !row) {
      return saveErrorMessage(saveError)
    }
    replace(row.id, toItem(row))
    return null
  }

  async function deleteNow(id: string) {
    pendingDeletes.delete(id)
    const { error: deleteError } = await supabase.from('tasks').delete().eq('id', id)
    if (deleteError) {
      toast.error('Could not delete the task.')
    } else {
      replace(id, null)
    }
    const next = new Set(hiddenIds.value)
    next.delete(id)
    hiddenIds.value = next
  }

  /** Ends every undo window now (app backgrounded / page left): pending deletes and one-time completions are sent. */
  function flushDeletes() {
    for (const [id, timer] of pendingDeletes) {
      clearTimeout(timer)
      void deleteNow(id)
    }
    for (const [id, entry] of pendingCompletes) {
      clearTimeout(entry.timer)
      void sendOneTime(id)
    }
  }

  /**
   * Delete with undo (features/TASKS.md §10): the row disappears at once, the delete runs when the undo window
   * ends, so Undo loses nothing.
   */
  function deleteTask(task: TaskListItem) {
    if (offline.value) {
      toast(NEEDS_CONNECTION)
      return
    }
    hiddenIds.value = new Set([...hiddenIds.value, task.id])
    pendingDeletes.set(task.id, setTimeout(() => void deleteNow(task.id), UNDO_TOAST_MS))
    toast(`Deleted “${task.title}”`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          clearTimeout(pendingDeletes.get(task.id))
          pendingDeletes.delete(task.id)
          const next = new Set(hiddenIds.value)
          next.delete(task.id)
          hiddenIds.value = next
        },
      },
    })
  }

  return {
    tasks,
    today,
    pending,
    error,
    refresh,
    quickAdd,
    complete,
    saveTask,
    deleteTask,
    completeMany,
    deleteMany,
    updateMany,
    timezone,
    /** No connection to the server: completions are queued, other changes need the connection. */
    offline,
    /** Completions made offline waiting to be sent, and whether they are being sent now. */
    pendingCompletions: outbox.pendingCount,
    syncing: outbox.syncing,
  }
}
