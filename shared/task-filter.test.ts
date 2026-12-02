import { describe, expect, it } from 'vitest'
import {
  EMPTY_FACETS,
  UNASSIGNED,
  activeFacetCount,
  countByStatus,
  filterTasks,
  groupTasks,
  isTaskGroupBy,
  matchesQuery,
  splitByVisibility,
  type FilterableTask,
  type TaskFacets,
} from './task-filter'

const TODAY = '2026-11-28'
const CLEANING = 'c1'
const MAINTENANCE = 'c2'
const KITCHEN = 'r1'
const BALCONY = 'r2'
const DANA = 'u1'
const NOA = 'u2'

function task(title: string, fields: Partial<FilterableTask> = {}): FilterableTask & { title: string } {
  return {
    title,
    description: null,
    dueDate: null,
    kind: 'one_time',
    categoryId: null,
    roomId: null,
    assignedTo: null,
    ...fields,
  }
}

const TASKS = [
  task('Clean AC filters', { dueDate: '2026-11-24', kind: 'recurring', categoryId: MAINTENANCE }),
  task('Water plants', { dueDate: TODAY, kind: 'recurring', roomId: BALCONY, assignedTo: NOA }),
  task('Descale the kettle', { dueDate: '2026-12-07', kind: 'recurring', categoryId: CLEANING, roomId: KITCHEN }),
  task('Fix bathroom faucet', { dueDate: '2026-11-30', categoryId: MAINTENANCE, description: 'Buy a new washer', assignedTo: DANA }),
  task('Call the plumber', { categoryId: MAINTENANCE }),
  task('לקנות מנורה לסלון'),
]

const titles = (tasks: { title: string }[]) => tasks.map(t => t.title)
const facets = (f: Partial<TaskFacets>) => ({ ...EMPTY_FACETS, ...f })

describe('status', () => {
  it('all = every open task', () => {
    expect(filterTasks(TASKS, 'all', EMPTY_FACETS, TODAY)).toHaveLength(6)
  })

  it('upcoming = dated today or later; overdue = dated before today; undated is neither', () => {
    expect(titles(filterTasks(TASKS, 'upcoming', EMPTY_FACETS, TODAY))).toEqual(['Water plants', 'Descale the kettle', 'Fix bathroom faucet'])
    expect(titles(filterTasks(TASKS, 'overdue', EMPTY_FACETS, TODAY))).toEqual(['Clean AC filters'])
  })

  it('a task due today becomes overdue tomorrow', () => {
    expect(titles(filterTasks(TASKS, 'overdue', EMPTY_FACETS, '2026-11-29'))).toEqual(['Clean AC filters', 'Water plants'])
  })
})

describe('facets', () => {
  it('category, room and type combine with AND', () => {
    expect(titles(filterTasks(TASKS, 'all', facets({ categoryId: MAINTENANCE }), TODAY))).toEqual(['Clean AC filters', 'Fix bathroom faucet', 'Call the plumber'])
    expect(titles(filterTasks(TASKS, 'all', facets({ categoryId: MAINTENANCE, kind: 'one_time' }), TODAY))).toEqual(['Fix bathroom faucet', 'Call the plumber'])
    expect(titles(filterTasks(TASKS, 'all', facets({ roomId: KITCHEN }), TODAY))).toEqual(['Descale the kettle'])
    expect(titles(filterTasks(TASKS, 'upcoming', facets({ kind: 'recurring' }), TODAY))).toEqual(['Water plants', 'Descale the kettle'])
  })

  it('assignee: a member, or unassigned', () => {
    expect(titles(filterTasks(TASKS, 'all', facets({ assignee: DANA }), TODAY))).toEqual(['Fix bathroom faucet'])
    expect(titles(filterTasks(TASKS, 'all', facets({ assignee: NOA, roomId: BALCONY }), TODAY))).toEqual(['Water plants'])
    expect(filterTasks(TASKS, 'all', facets({ assignee: UNASSIGNED }), TODAY)).toHaveLength(4)
    expect(filterTasks(TASKS, 'all', facets({ assignee: DANA, categoryId: CLEANING }), TODAY)).toEqual([])
  })

  it('counts the active facets (not the search text)', () => {
    expect(activeFacetCount(EMPTY_FACETS)).toBe(0)
    expect(activeFacetCount(facets({ categoryId: CLEANING, kind: 'recurring', query: 'x' }))).toBe(2)
    expect(activeFacetCount(facets({ roomId: KITCHEN, categoryId: CLEANING, assignee: UNASSIGNED, kind: 'one_time' }))).toBe(4)
  })
})

describe('search', () => {
  it('matches title and notes, ignoring case; every word must match', () => {
    expect(titles(filterTasks(TASKS, 'all', facets({ query: 'ac FILTER' }), TODAY))).toEqual(['Clean AC filters'])
    expect(titles(filterTasks(TASKS, 'all', facets({ query: 'washer' }), TODAY))).toEqual(['Fix bathroom faucet'])
    expect(titles(filterTasks(TASKS, 'all', facets({ query: 'plumber faucet' }), TODAY))).toEqual([])
  })

  it('finds Hebrew text', () => {
    expect(titles(filterTasks(TASKS, 'all', facets({ query: 'מנורה' }), TODAY))).toEqual(['לקנות מנורה לסלון'])
  })

  it('blank search matches everything', () => {
    expect(matchesQuery(TASKS[0]!, '   ')).toBe(true)
  })
})

describe('countByStatus', () => {
  it('counts each open status with facets and search applied', () => {
    expect(countByStatus(TASKS, EMPTY_FACETS, TODAY)).toEqual({ all: 6, upcoming: 3, overdue: 1 })
    expect(countByStatus(TASKS, facets({ categoryId: MAINTENANCE }), TODAY)).toEqual({ all: 3, upcoming: 1, overdue: 1 })
    expect(countByStatus(TASKS, facets({ query: 'kettle' }), TODAY)).toEqual({ all: 1, upcoming: 1, overdue: 0 })
  })
})

describe('groupTasks', () => {
  const t = (title: string, roomName: string | null, categoryName: string | null, assignedTo: string | null = null) => ({
    title,
    roomId: roomName ? `room-${roomName}` : null,
    roomName,
    categoryId: categoryName ? `cat-${categoryName}` : null,
    categoryName,
    assignedTo,
  })
  const tasks = [
    t('Water plants', 'Balcony', 'Garden'),
    t('Fix bathroom faucet', null, 'Maintenance'),
    t('Clean AC filters', 'Living room', 'Maintenance'),
    t('Prepare balcony for winter', 'Balcony', null),
    t('לנקות את המקרר', 'מטבח', 'Cleaning'),
  ]

  it('keeps one group in list order when not grouping', () => {
    const groups = groupTasks(tasks, 'none')
    expect(groups).toHaveLength(1)
    expect(groups[0]!.tasks.map(x => x.title)).toEqual(tasks.map(x => x.title))
  })

  it('groups by room, ordered by name, with "No room" last and list order kept inside', () => {
    const groups = groupTasks(tasks, 'room')
    expect(groups.map(g => g.name)).toEqual(['Balcony', 'Living room', 'מטבח', null])
    expect(groups[0]!.tasks.map(x => x.title)).toEqual(['Water plants', 'Prepare balcony for winter'])
    expect(groups.at(-1)!.key).toBe('')
    expect(groups.at(-1)!.tasks.map(x => x.title)).toEqual(['Fix bathroom faucet'])
  })

  it('groups by category', () => {
    const groups = groupTasks(tasks, 'category')
    expect(groups.map(g => g.name)).toEqual(['Cleaning', 'Garden', 'Maintenance', null])
    expect(groups[2]!.tasks.map(x => x.title)).toEqual(['Fix bathroom faucet', 'Clean AC filters'])
  })

  it('groups by assignee with member names, "Unassigned" last', () => {
    const people = [
      t('Water plants', null, null, 'u-noa'),
      t('Fix bathroom faucet', null, null, null),
      t('Clean AC filters', null, null, 'u-ariel'),
      t('Feed the fish', null, null, 'u-noa'),
      t('Old task', null, null, 'u-gone'),
    ]
    const names = new Map([['u-noa', 'Noa'], ['u-ariel', 'Ariel']])
    const groups = groupTasks(people, 'assignee', names)
    expect(groups.map(g => g.name)).toEqual(['Ariel', 'Former member', 'Noa', null])
    expect(groups.find(g => g.name === 'Noa')!.tasks.map(x => x.title)).toEqual(['Water plants', 'Feed the fish'])
    expect(groups.at(-1)!.tasks.map(x => x.title)).toEqual(['Fix bathroom faucet'])
  })

  it('returns no groups for no tasks', () => {
    expect(groupTasks([], 'room')).toEqual([])
  })

  it('recognizes valid group-by values only', () => {
    expect(isTaskGroupBy('room')).toBe(true)
    expect(isTaskGroupBy('assignee')).toBe(true)
    expect(isTaskGroupBy('kind')).toBe(false)
    expect(isTaskGroupBy(undefined)).toBe(false)
  })
})

describe('splitByVisibility (FB-015)', () => {
  const a = { id: 'a', visibility: 'shared' as const }
  const b = { id: 'b', visibility: 'private' as const }
  const c = { id: 'c', visibility: 'shared' as const }

  it('is one list when nothing is private', () => {
    expect(splitByVisibility([a, c])).toEqual([{ key: 'all', tasks: [a, c] }])
    expect(splitByVisibility([])).toEqual([{ key: 'all', tasks: [] }])
  })

  it('puts private tasks first, keeping order', () => {
    expect(splitByVisibility([a, b, c])).toEqual([{ key: 'private', tasks: [b] }, { key: 'shared', tasks: [a, c] }])
  })

  it('leaves out an empty shared section', () => {
    expect(splitByVisibility([b])).toEqual([{ key: 'private', tasks: [b] }])
  })
})
