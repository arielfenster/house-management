import { describe, expect, it } from 'vitest'
import {
  dueOverdueReminders,
  dueReminders,
  isOverdueReminderDue,
  overdueMessage,
  formatHour,
  isReminderDue,
  localHour,
  localMinute,
  normalizeTime,
  reminderDaysLabel,
  reminderHoursLabel,
  reminderMessage,
  reminderRecipients,
  timeToMinutes,
  upcomingReminders,
  type ReminderMember,
  type ReminderTask,
} from './reminders'

const ARIEL: ReminderMember = { userId: 'ariel', reminderDaysBefore: 1, reminderHour: 9, notificationsEnabled: true }
const NOA: ReminderMember = { userId: 'noa', reminderDaysBefore: 3, reminderHour: 20, notificationsEnabled: true }

function task(fields: Partial<ReminderTask> = {}): ReminderTask {
  return {
    id: 't1',
    title: 'Clean AC filters',
    dueDate: '2026-12-10',
    remindDaysBefore: null,
    visibility: 'shared',
    createdBy: 'ariel',
    assignedTo: null,
    ...fields,
  }
}

describe('recipients', () => {
  it('unassigned shared task: every member with notifications on', () => {
    expect(reminderRecipients(task(), [ARIEL, NOA]).map(m => m.userId)).toEqual(['ariel', 'noa'])
    expect(reminderRecipients(task(), [ARIEL, { ...NOA, notificationsEnabled: false }]).map(m => m.userId)).toEqual(['ariel'])
  })

  it('assigned: only the assignee; private: only the creator', () => {
    expect(reminderRecipients(task({ assignedTo: 'noa' }), [ARIEL, NOA]).map(m => m.userId)).toEqual(['noa'])
    expect(reminderRecipients(task({ visibility: 'private', createdBy: 'ariel', assignedTo: 'ariel' }), [ARIEL, NOA]).map(m => m.userId)).toEqual(['ariel'])
    // A creator who left the household is not a member: nobody.
    expect(reminderRecipients(task({ visibility: 'private', createdBy: 'gone' }), [ARIEL, NOA])).toEqual([])
  })

  it('undated tasks are never reminded', () => {
    expect(reminderRecipients(task({ dueDate: null }), [ARIEL])).toEqual([])
  })
})

describe('isReminderDue', () => {
  const t = task({ dueDate: '2026-12-10' }) as ReminderTask & { dueDate: string }

  it('due from the reminder hour on the reminder date until the due date', () => {
    // Ariel: 1 day before at 09:00 → 2026-12-09 09:00.
    expect(isReminderDue(t, ARIEL, '2026-12-09', 8)).toBe(false)
    expect(isReminderDue(t, ARIEL, '2026-12-09', 9)).toBe(true)
    expect(isReminderDue(t, ARIEL, '2026-12-10', 0)).toBe(true)
    expect(isReminderDue(t, ARIEL, '2026-12-11', 12)).toBe(false)
    expect(isReminderDue(t, ARIEL, '2026-12-01', 23)).toBe(false)
  })

  it('the per-task override wins over the member default; 0 = on the due date', () => {
    expect(isReminderDue({ ...t, remindDaysBefore: 7 }, ARIEL, '2026-12-03', 9)).toBe(true)
    expect(isReminderDue({ ...t, remindDaysBefore: 0 }, ARIEL, '2026-12-09', 23)).toBe(false)
    expect(isReminderDue({ ...t, remindDaysBefore: 0 }, ARIEL, '2026-12-10', 9)).toBe(true)
  })

  it('a late job run still sends (window = reminder time … end of the due date)', () => {
    expect(isReminderDue(t, NOA, '2026-12-08', 3)).toBe(true)
  })
})

describe('dueReminders', () => {
  it('lists each due (task, user) with days until due', () => {
    const tasks = [task({ id: 'a', dueDate: '2026-12-10' }), task({ id: 'b', dueDate: '2026-12-20' }), task({ id: 'c', dueDate: null })]
    expect(dueReminders(tasks, [ARIEL, NOA], '2026-12-09', 21)).toEqual([
      { taskId: 'a', userId: 'ariel', dueDate: '2026-12-10', title: 'Clean AC filters', daysUntilDue: 1, dueTime: null, onDueTime: false },
      { taskId: 'a', userId: 'noa', dueDate: '2026-12-10', title: 'Clean AC filters', daysUntilDue: 1, dueTime: null, onDueTime: false },
    ])
  })
})

describe('texts and time', () => {
  it('formats messages, labels and hours', () => {
    expect(reminderMessage('Water plants', 0)).toEqual({ title: 'Water plants', body: 'Due today' })
    expect(reminderMessage('Water plants', 1).body).toBe('Due tomorrow')
    expect(reminderMessage('Water plants', 7).body).toBe('Due in 7 days')
    expect(reminderDaysLabel(0)).toBe('On the due date')
    expect(reminderDaysLabel(1)).toBe('1 day before')
    expect(reminderDaysLabel(14)).toBe('14 days before')
    expect(formatHour(9)).toBe('09:00')
  })

  it('reads the hour in the household timezone', () => {
    const now = new Date('2026-11-28T23:30:00Z')
    expect(localHour('UTC', now)).toBe(23)
    expect(localHour('Asia/Jerusalem', now)).toBe(1)
    expect(localHour('America/New_York', now)).toBe(18)
  })
})

describe('upcomingReminders', () => {
  it('my next reminders, soonest first, past due dates skipped', () => {
    const tasks = [
      task({ id: 'later', title: 'Later', dueDate: '2026-12-20' }),
      task({ id: 'soon', title: 'Soon', dueDate: '2026-12-02', remindDaysBefore: 0 }),
      task({ id: 'past', title: 'Past', dueDate: '2026-11-27' }),
      task({ id: 'noa', title: 'Noa only', dueDate: '2026-12-01', assignedTo: 'noa' }),
      task({ id: 'already', title: 'Reminder passed', dueDate: '2026-11-29' }),
    ]
    expect(upcomingReminders(tasks, ARIEL, '2026-11-28').map(r => [r.taskId, r.remindOn])).toEqual([
      ['already', '2026-11-28'],
      ['soon', '2026-12-02'],
      ['later', '2026-12-19'],
    ])
  })
})

describe('hour-based reminders (FB-006, D42)', () => {
  /** A dated task (the helper's dueDate is nullable). */
  const dated = (fields: Partial<ReminderTask>) => ({ ...task(fields), dueDate: '2026-12-10' })
  const evening = dated({ dueTime: '18:30', remindHoursBefore: 3 })

  it('reminds N hours before the due time, from that minute until the due date ends', () => {
    expect(isReminderDue(evening, ARIEL, '2026-12-10', 15, 15)).toBe(false)
    expect(isReminderDue(evening, ARIEL, '2026-12-10', 15, 30)).toBe(true)
    expect(isReminderDue(evening, ARIEL, '2026-12-10', 23, 45)).toBe(true)
    expect(isReminderDue(evening, ARIEL, '2026-12-11', 0, 0)).toBe(false)
    // The day-based default (1 day before at 09:00) no longer applies.
    expect(isReminderDue(evening, ARIEL, '2026-12-09', 9, 0)).toBe(false)
  })

  it('crosses midnight backwards', () => {
    const early = dated({ dueTime: '01:00', remindHoursBefore: 3 })
    expect(isReminderDue(early, ARIEL, '2026-12-09', 21, 45)).toBe(false)
    expect(isReminderDue(early, ARIEL, '2026-12-09', 22, 0)).toBe(true)
  })

  it('never late: sent on the last 15-minute run at or before the moment', () => {
    const odd = dated({ dueTime: '18:20', remindHoursBefore: 0 })
    expect(isReminderDue(odd, ARIEL, '2026-12-10', 18, 0)).toBe(false)
    expect(isReminderDue(odd, ARIEL, '2026-12-10', 18, 15)).toBe(true)
    const quarter = dated({ dueTime: '18:30', remindHoursBefore: 0 })
    expect(isReminderDue(quarter, ARIEL, '2026-12-10', 18, 15)).toBe(false)
    expect(isReminderDue(quarter, ARIEL, '2026-12-10', 18, 30)).toBe(true)
  })

  it('on due time: "Due now (18:30)"', () => {
    const now = dated({ dueTime: '18:30', remindHoursBefore: 0 })
    const [due] = dueReminders([now], [ARIEL], '2026-12-10', 18, 30)
    expect(due).toMatchObject({ onDueTime: true, dueTime: '18:30' })
    expect(reminderMessage('Water plants', 0, '18:30', true).body).toBe('Due now (18:30)')
    expect(reminderHoursLabel(0)).toBe('On due time')
  })

  it('a due time without an hour override keeps the day-based timing', () => {
    const timed = dated({ dueTime: '18:30' })
    expect(isReminderDue(timed, ARIEL, '2026-12-09', 9, 0)).toBe(true)
    expect(isReminderDue(timed, ARIEL, '2026-12-09', 8, 59)).toBe(false)
  })

  it('message and job output include the due time when due today or tomorrow', () => {
    expect(reminderMessage('Water plants', 0, '18:30').body).toBe('Due today at 18:30')
    expect(reminderMessage('Water plants', 1, '09:00').body).toBe('Due tomorrow at 09:00')
    expect(reminderMessage('Water plants', 4, '09:00').body).toBe('Due in 4 days')
    const due = dueReminders([{ ...evening, dueTime: '18:30:00' }], [ARIEL], '2026-12-10', 16, 0)
    expect(due).toEqual([expect.objectContaining({ taskId: 't1', userId: 'ariel', dueTime: '18:30', daysUntilDue: 0 })])
  })

  it('upcoming list shows the reminder time', () => {
    const [next] = upcomingReminders([evening], ARIEL, '2026-12-01')
    expect(next).toMatchObject({ remindOn: '2026-12-10', hour: 15, minute: 30 })
  })

  it('time helpers', () => {
    expect(timeToMinutes('18:30')).toBe(1110)
    expect(timeToMinutes('18:30:00')).toBe(1110)
    expect(timeToMinutes('25:00')).toBeNull()
    expect(normalizeTime('07:05:00')).toBe('07:05')
    expect(normalizeTime(null)).toBeNull()
    expect(reminderHoursLabel(1)).toBe('1 hour before')
    expect(reminderHoursLabel(3)).toBe('3 hours before')
    expect(localMinute('Asia/Kolkata', new Date('2026-12-10T10:00:00Z'))).toBe(30)
  })
})

describe('overdue reminders (D43)', () => {
  const dated = (fields: Partial<ReminderTask>) => ({ ...task(fields), dueDate: '2026-12-10' })

  it('date-only: every day after the due date at the reminder hour, not on the due date', () => {
    const t = dated({})
    expect(isOverdueReminderDue(t, ARIEL, '2026-12-10', 23, 59)).toBe(false)
    expect(isOverdueReminderDue(t, ARIEL, '2026-12-11', 8, 59)).toBe(false)
    expect(isOverdueReminderDue(t, ARIEL, '2026-12-11', 9, 0)).toBe(true)
    expect(isOverdueReminderDue(t, ARIEL, '2026-12-25', 9, 0)).toBe(true)
  })

  it('with a due time: also an hour after it on the due date (not if that is past midnight)', () => {
    expect(isOverdueReminderDue(dated({ dueTime: '09:00' }), ARIEL, '2026-12-10', 9, 59)).toBe(false)
    expect(isOverdueReminderDue(dated({ dueTime: '09:00' }), ARIEL, '2026-12-10', 10, 0)).toBe(true)
    expect(isOverdueReminderDue(dated({ dueTime: '23:30' }), ARIEL, '2026-12-10', 23, 59)).toBe(false)
  })

  it('lists one per recipient and day; members who turned overdue reminders off are skipped', () => {
    const tasks = [task({ id: 'late', dueDate: '2026-12-08' }), task({ id: 'future', dueDate: '2026-12-12' }), task({ id: 'none', dueDate: null })]
    const list = dueOverdueReminders(tasks, [ARIEL, { ...NOA, overdueRemindersEnabled: false }], '2026-12-10', 9, 0)
    expect(list).toEqual([
      { taskId: 'late', userId: 'ariel', dueDate: '2026-12-08', title: 'Clean AC filters', daysOverdue: 2, dueTime: null, remindOn: '2026-12-10' },
    ])
  })

  it('messages', () => {
    expect(overdueMessage('Water plants', 0, '09:00')).toEqual({ title: 'Overdue: Water plants', body: 'Was due today at 09:00' })
    expect(overdueMessage('Water plants', 1).body).toBe('Was due yesterday')
    expect(overdueMessage('Water plants', 4).body).toBe('4 days overdue')
  })
})
