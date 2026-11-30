import { EMPTY_FACETS, isTaskGroupBy, type TaskFacets, type TaskGroupBy, type TaskStatusFilter } from '#shared/task-filter'

const ONE_YEAR_S = 60 * 60 * 24 * 365

/** Task list filter state (TASKS-009), kept while navigating between the app's pages. */
export function useTaskFilters() {
  const status = useState<TaskStatusFilter>('task-filter-status', () => 'all')
  const facets = useState<TaskFacets>('task-filter-facets', () => ({ ...EMPTY_FACETS }))
  /** The Filters sheet. */
  const filtersOpen = useState('task-filters-open', () => false)
  // Group by room/category (FB-003, D39): remembered on this device in a cookie, so the server renders the same
  // grouping (no jump after load). Not a filter: "Clear all" leaves it.
  const groupByCookie = useCookie<string>('task-group-by', {
    default: () => 'none',
    maxAge: ONE_YEAR_S,
    sameSite: 'lax',
  })
  const groupBy = computed<TaskGroupBy>({
    get: () => (isTaskGroupBy(groupByCookie.value) ? groupByCookie.value : 'none'),
    set: (value) => {
      groupByCookie.value = value
    },
  })

  function setFacet<K extends keyof TaskFacets>(key: K, value: TaskFacets[K]) {
    facets.value = { ...facets.value, [key]: value }
  }

  /** Room, category, assignee and type back to "any" (the search text stays). */
  function clearFacets() {
    facets.value = { ...EMPTY_FACETS, query: facets.value.query }
  }

  /** Filters and search text. */
  function clearAll() {
    facets.value = { ...EMPTY_FACETS }
  }

  return {
    status,
    facets,
    filtersOpen,
    groupBy,
    setFacet,
    clearFacets,
    clearAll,
  }
}
