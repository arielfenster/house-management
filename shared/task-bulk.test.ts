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

describe('assignableIds (FB-015)', () => {
  const tasks = [
    { id: 'shared', visibility: 'shared' as const, createdBy: 'ariel' },
    { id: 'mine', visibility: 'private' as const, createdBy: 'ariel' },
  ]

  it('skips private tasks assigned to someone other than their creator', () => {
    expect(assignableIds(tasks, 'noa')).toEqual({ ids: ['shared'], skipped: 1 })
  })

  it('keeps every task when assigning to the creator or to nobody', () => {
    expect(assignableIds(tasks, 'ariel')).toEqual({ ids: ['shared', 'mine'], skipped: 0 })
    expect(assignableIds(tasks, null)).toEqual({ ids: ['shared', 'mine'], skipped: 0 })
  })
})
