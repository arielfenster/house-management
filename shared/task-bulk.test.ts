import { describe, expect, it } from 'vitest'
import { assignableIds, taskCount, undoGroups } from './task-bulk'

describe('undoGroups', () => {
  it('restores each task to its own previous value, one group per distinct value', () => {
    expect(undoGroups([
      {
        id: 'a',
        value: 'kitchen',
      },
      {
        id: 'b',
        value: null,
      },
      {
        id: 'c',
        value: 'kitchen',
      },
    ])).toEqual([
      {
        value: 'kitchen',
        ids: ['a', 'c'],
      },
      {
        value: null,
        ids: ['b'],
      },
    ])
  })

  it('is empty for no tasks', () => {
    expect(undoGroups([])).toEqual([])
  })
})

describe('taskCount', () => {
  it('says task or tasks', () => {
    expect(taskCount(1)).toBe('1 task')
    expect(taskCount(4)).toBe('4 tasks')
  })
})

describe('assignableIds (FB-016)', () => {
  const tasks = [
    { id: 'shared', visibility: 'shared' as const },
    { id: 'mine', visibility: 'private' as const },
  ]

  it('leaves out private tasks: they stay with their creator', () => {
    expect(assignableIds(tasks)).toEqual({ ids: ['shared'], skipped: 1 })
  })

  it('keeps every shared task', () => {
    expect(assignableIds([tasks[0]!])).toEqual({ ids: ['shared'], skipped: 0 })
  })
})
