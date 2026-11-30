import { describe, expect, it } from 'vitest'
import { taskCount, undoGroups } from './task-bulk'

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
