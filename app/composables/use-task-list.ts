import * as v from 'valibot'
import { taskListNameSchema } from '#shared/validation/task'

/**
 * The household's task categories, rooms or file groups (D3: per household, seeded with defaults, freely
 * editable). Same table shape, so one composable serves all three.
 */
export type TaskListTable = 'task_categories' | 'rooms' | 'file_groups'

export interface TaskListOptions {
  /** A name that cannot be used because the "none" choice already shows it (file groups: "General files", D25). */
  reservedName?: string
}

export interface TaskListValue {
  id: string
  name: string
}

export type TaskListResult =
  | { ok: true, value: TaskListValue }
  | { ok: false, message: string }

/** Postgres error → message for the inline editor. */
function listErrorMessage(code: string | undefined): string {
  return code === '23505' ? 'That name already exists.' : 'Could not save. Please try again.'
}

/**
 * Load, create, rename and delete categories or rooms (TASKS-008). Any member may manage them (RLS).
 * Deleting one clears it on tasks (`on delete set null`); callers refresh the task list after rename/delete.
 */
export function useTaskList(table: TaskListTable, options: TaskListOptions = {}) {
  const supabase = useSupabaseClient()
  const { membership } = useMembership()
  const householdId = computed(() => membership.value?.householdId ?? null)

  const { data, refresh } = useAsyncData(
    `task-list-${table}`,
    async (): Promise<TaskListValue[]> => {
      if (!householdId.value) {
        return []
      }
      const { data: rows, error } = await supabase
        .from(table)
        .select('id, name')
        .eq('household_id', householdId.value)
      if (error) {
        return []
      }
      return rows.sort((a, b) => a.name.localeCompare(b.name))
    },
    {
      watch: [householdId],
      default: () => [],
    },
  )

  /** Validated, trimmed name, or the message to show. */
  function checkName(rawName: string): { ok: true, name: string } | { ok: false, message: string } {
    const name = v.safeParse(taskListNameSchema, rawName)
    if (!name.success) {
      return {
        ok: false,
        message: name.issues[0].message,
      }
    }
    if (options.reservedName && name.output.toLocaleLowerCase() === options.reservedName.toLocaleLowerCase()) {
      return {
        ok: false,
        message: `“${options.reservedName}” is already the default.`,
      }
    }
    return {
      ok: true,
      name: name.output,
    }
  }

  function sorted(values: TaskListValue[]): TaskListValue[] {
    return [...values].sort((a, b) => a.name.localeCompare(b.name))
  }

  async function create(rawName: string): Promise<TaskListResult> {
    const name = checkName(rawName)
    if (!name.ok) {
      return name
    }
    if (!householdId.value) {
      return {
        ok: false,
        message: listErrorMessage(undefined),
      }
    }
    const { data: row, error } = await supabase
      .from(table)
      .insert({ household_id: householdId.value, name: name.name })
      .select('id, name')
      .single()
    if (error || !row) {
      return {
        ok: false,
        message: listErrorMessage(error?.code),
      }
    }
    data.value = sorted([...data.value, row])
    return {
      ok: true,
      value: row,
    }
  }

  async function rename(id: string, rawName: string): Promise<TaskListResult> {
    const name = checkName(rawName)
    if (!name.ok) {
      return name
    }
    const { data: row, error } = await supabase
      .from(table)
      .update({ name: name.name })
      .eq('id', id)
      .select('id, name')
      .single()
    if (error || !row) {
      return {
        ok: false,
        message: listErrorMessage(error?.code),
      }
    }
    data.value = sorted(data.value.map(item => (item.id === id ? row : item)))
    return {
      ok: true,
      value: row,
    }
  }

  /** Resolves to an error message, or null when deleted. */
  async function remove(id: string): Promise<string | null> {
    const { error } = await supabase.from(table).delete().eq('id', id)
    if (error) {
      return 'Could not delete. Please try again.'
    }
    data.value = data.value.filter(item => item.id !== id)
    return null
  }

  return {
    values: data,
    refresh,
    create,
    rename,
    remove,
  }
}
