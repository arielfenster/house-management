/**
 * Task list filters and search (features/TASKS.md §5, TASKS-009). Pure functions; dates are household-local
 * `YYYY-MM-DD` strings and `today` comes from `localToday(household.timezone)`.
 *
 * Status (for open tasks):
 *   all       every open task
 *   upcoming  has a due date, today or later
 *   overdue   due date before today (undated tasks are never overdue)
 * There is no "completed" list (FB-004, D40): completing a one-time task deletes it.
 * Facets (room, category, assignee, type) and the search text apply on top of any status.
 */

export const TASK_STATUS_FILTERS = ['all', 'upcoming', 'overdue'] as const
export type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number]
/** Kept as an alias: every status filter is about open tasks now. */
export type OpenTaskStatusFilter = TaskStatusFilter

/** Assignee facet value for tasks assigned to nobody. */
export const UNASSIGNED = 'unassigned'

export interface TaskFacets {
  categoryId: string | null
  roomId: string | null
  /** A member id, UNASSIGNED, or null for anyone. */
  assignee: string | null
  kind: 'one_time' | 'recurring' | null
  /** Free text over title and notes. */
  query: string
}

export interface FilterableTask {
  title: string
  description: string | null
  dueDate: string | null
  kind: 'one_time' | 'recurring'
  categoryId: string | null
  roomId: string | null
  assignedTo: string | null
}

export const EMPTY_FACETS: TaskFacets = {
  categoryId: null,
  roomId: null,
  assignee: null,
  kind: null,
  query: '',
}

/** Number of facets in use (for the filter button badge); search text is shown separately. */
export function activeFacetCount(facets: TaskFacets): number {
  return [facets.categoryId, facets.roomId, facets.assignee, facets.kind].filter(value => value !== null).length
}

export function matchesStatus(task: FilterableTask, status: OpenTaskStatusFilter, today: string): boolean {
  switch (status) {
    case 'all':
      return true
    case 'upcoming':
      return task.dueDate !== null && task.dueDate >= today
    case 'overdue':
      return task.dueDate !== null && task.dueDate < today
  }
}

/** Case-insensitive; every word must appear in the title or notes ("ac filter" finds "Clean AC filters"). */
export function matchesQuery(task: FilterableTask, query: string): boolean {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) {
    return true
  }
  const haystack = `${task.title}\n${task.description ?? ''}`.toLocaleLowerCase()
  return words.every(word => haystack.includes(word))
}

export function matchesFacets(task: FilterableTask, facets: TaskFacets): boolean {
  return (facets.categoryId === null || task.categoryId === facets.categoryId)
    && (facets.roomId === null || task.roomId === facets.roomId)
    && (facets.assignee === null
      || (facets.assignee === UNASSIGNED ? task.assignedTo === null : task.assignedTo === facets.assignee))
    && (facets.kind === null || task.kind === facets.kind)
    && matchesQuery(task, facets.query)
}

export function filterTasks<T extends FilterableTask>(
  tasks: readonly T[],
  status: OpenTaskStatusFilter,
  facets: TaskFacets,
  today: string,
): T[] {
  return tasks.filter(task => matchesStatus(task, status, today) && matchesFacets(task, facets))
}

/** Tab counts for the open statuses, with the current facets and search applied. */
export function countByStatus(
  tasks: readonly FilterableTask[],
  facets: TaskFacets,
  today: string,
): Record<OpenTaskStatusFilter, number> {
  const visible = tasks.filter(task => matchesFacets(task, facets))
  return {
    all: visible.length,
    upcoming: visible.filter(task => matchesStatus(task, 'upcoming', today)).length,
    overdue: visible.filter(task => matchesStatus(task, 'overdue', today)).length,
  }
}

/**
 * Grouping (FB-003, D39): the list can be shown under section headings by room, category or assignee, like the
 * shopping list. Groups are ordered by name (locale-aware, Hebrew too) with the "No room" / "No category" /
 * "Unassigned" group last; tasks keep
 * their order (the list's sort) inside each group. Only groups that have tasks are returned.
 */
export const TASK_GROUP_BY = ['none', 'room', 'category', 'assignee'] as const
export type TaskGroupBy = (typeof TASK_GROUP_BY)[number]

export function isTaskGroupBy(value: unknown): value is TaskGroupBy {
  return typeof value === 'string' && (TASK_GROUP_BY as readonly string[]).includes(value)
}

export interface GroupableTask {
  roomId: string | null
  roomName: string | null
  categoryId: string | null
  categoryName: string | null
  assignedTo: string | null
}

export interface TaskGroup<T> {
  /** The room/category id; '' for tasks without one; 'all' when not grouping. */
  key: string
  /** Heading text; null for the tasks without a room/category (and when not grouping). */
  name: string | null
  tasks: T[]
}

/**
 * `memberNames` names the assignee groups (by member id); an id it does not know (should not happen: leaving members
 * are unassigned) is shown as "Former member".
 */
export function groupTasks<T extends GroupableTask>(
  tasks: readonly T[],
  by: TaskGroupBy,
  memberNames: ReadonlyMap<string, string> = new Map(),
): TaskGroup<T>[] {
  if (by === 'none') {
    return [{
      key: 'all',
      name: null,
      tasks: [...tasks],
    }]
  }
  const groups = new Map<string, TaskGroup<T>>()
  for (const task of tasks) {
    const id = by === 'room' ? task.roomId : by === 'category' ? task.categoryId : task.assignedTo
    const name = by === 'room'
      ? task.roomName
      : by === 'category'
        ? task.categoryName
        : (task.assignedTo ? memberNames.get(task.assignedTo) ?? 'Former member' : null)
    const key = id ?? ''
    const group = groups.get(key)
    if (group) {
      group.tasks.push(task)
    } else {
      groups.set(key, {
        key,
        name: id ? name : null,
        tasks: [task],
      })
    }
  }
  return [...groups.values()].sort((a, b) => {
    if (a.name === null || b.name === null) {
      return a.name === null ? (b.name === null ? 0 : 1) : -1
    }
    return a.name.localeCompare(b.name)
  })
}

/**
 * Private tasks (FB-015, D44): when any are shown, the list is split into a "Private" section (only you see these)
 * above a "Shared" one; otherwise it is one list. Empty sections are left out. Order inside each is kept.
 */
export interface VisibilitySection<T> {
  key: 'private' | 'shared' | 'all'
  tasks: T[]
}

export function splitByVisibility<T extends { visibility: 'private' | 'shared' }>(tasks: readonly T[]): VisibilitySection<T>[] {
  const privateTasks = tasks.filter(task => task.visibility === 'private')
  if (!privateTasks.length) {
    return [{
      key: 'all',
      tasks: [...tasks],
    }]
  }
  const sharedTasks = tasks.filter(task => task.visibility === 'shared')
  const sections: VisibilitySection<T>[] = [{
    key: 'private',
    tasks: privateTasks,
  }]
  if (sharedTasks.length) {
    sections.push({
      key: 'shared',
      tasks: sharedTasks,
    })
  }
  return sections
}
