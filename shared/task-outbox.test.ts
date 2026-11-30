import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import { classifyCompletion, completionSyncSummary, isOwnCompletion, taskOutboxSchema, tasksSnapshotSchema } from './task-outbox'

describe('classifyCompletion', () => {
  it('keeps the completion for later without a response or without a session', () => {
    expect(classifyCompletion(undefined)).toBe('network')
    expect(classifyCompletion(0)).toBe('network')
    expect(classifyCompletion(401)).toBe('network')
  })

  it('is done on success', () => {
    expect(classifyCompletion(200)).toBe('done')
  })

  it('skips when someone else completed, rescheduled or deleted the task first', () => {
    expect(classifyCompletion(409)).toBe('skipped')
    expect(classifyCompletion(404)).toBe('skipped')
  })

  it('counts a one-time task that is already gone as done (completing deletes it, D40)', () => {
    expect(classifyCompletion(404, true)).toBe('done')
    expect(classifyCompletion(409, true)).toBe('skipped')
  })

  it('reports other errors as failed', () => {
    expect(classifyCompletion(400)).toBe('failed')
    expect(classifyCompletion(500)).toBe('failed')
  })
})

describe('isOwnCompletion', () => {
  const op = {
    taskId: 't1',
    expectedDueDate: '2026-12-01',
    queuedAt: '2026-11-30T08:00:00.000Z',
  }
  const mine = {
    completedBy: 'me',
    dueDateAtCompletion: '2026-12-01',
    completedAt: '2026-11-30T08:05:00.000Z',
  }

  it('recognizes a completion that reached the server although its response was lost', () => {
    expect(isOwnCompletion(mine, op, 'me')).toBe(true)
    // The device clock may run ahead of the server's.
    expect(isOwnCompletion({
      ...mine,
      completedAt: '2026-11-30T07:30:00.000Z',
    }, op, 'me')).toBe(true)
  })

  it('is someone else’s when another member completed it, another occurrence, or before we queued', () => {
    expect(isOwnCompletion(null, op, 'me')).toBe(false)
    expect(isOwnCompletion({
      ...mine,
      completedBy: 'partner',
    }, op, 'me')).toBe(false)
    expect(isOwnCompletion({
      ...mine,
      dueDateAtCompletion: '2026-11-24',
    }, op, 'me')).toBe(false)
    expect(isOwnCompletion({
      ...mine,
      completedAt: '2026-11-30T06:30:00.000Z',
    }, op, 'me')).toBe(false)
  })
})

describe('completionSyncSummary', () => {
  it('says nothing when nothing was sent', () => {
    expect(completionSyncSummary(0, 0, 0)).toBeNull()
  })

  it('counts synced, skipped and failed completions', () => {
    expect(completionSyncSummary(1, 0, 0)).toBe('Synced 1 offline completion.')
    expect(completionSyncSummary(2, 1, 0)).toBe('Synced 2 offline completions · 1 skipped (someone else updated the task first).')
    expect(completionSyncSummary(0, 2, 0)).toBe('Offline completions: 2 skipped (someone else updated those tasks first).')
    expect(completionSyncSummary(1, 0, 1)).toBe('Synced 1 offline completion · 1 could not be saved.')
  })
})

describe('storage shapes', () => {
  it('accepts queued completions and rejects malformed ones', () => {
    const ops = [
      {
        taskId: 't1',
        expectedDueDate: '2026-12-01',
        queuedAt: '2026-11-30T08:00:00.000Z',
      },
      {
        taskId: 't2',
        expectedDueDate: null,
        queuedAt: '2026-11-30T08:01:00.000Z',
      },
    ]
    expect(v.parse(taskOutboxSchema, JSON.parse(JSON.stringify(ops)))).toEqual(ops)
    expect(v.safeParse(taskOutboxSchema, [{ taskId: 't1' }]).success).toBe(false)
  })

  it('rejects a snapshot with an unknown recurrence unit', () => {
    const task = {
      id: 't1',
      title: 'Water plants',
      description: null,
      kind: 'recurring',
      dueDate: '2026-12-01',
      recurrenceUnit: 'week',
      recurrenceInterval: 1,
      categoryId: null,
      categoryName: null,
      roomId: null,
      roomName: null,
      assignedTo: null,
      remindDaysBefore: null,
      visibility: 'shared',
      createdBy: null,
      lastCompletedAt: null,
      completedAt: null,
      createdAt: '2026-11-01T10:00:00Z',
    }
    expect(v.safeParse(tasksSnapshotSchema, {
      timezone: 'Asia/Jerusalem',
      tasks: [task],
    }).success).toBe(true)
    expect(v.safeParse(tasksSnapshotSchema, {
      timezone: 'Asia/Jerusalem',
      tasks: [{
        ...task,
        recurrenceUnit: 'fortnight',
      }],
    }).success).toBe(false)
  })
})
