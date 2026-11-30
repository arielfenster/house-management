/**
 * Reminder rules (features/NOTIFICATIONS.md §9, docs/02-ARCHITECTURE.md "Notification processing", D6), shared by the
 * hourly job (server/utils/reminders.ts) and the upcoming-reminders list on /notifications. Pure functions.
 *
 * An open task with a due date (one-time or recurring) reminds each recipient once per occurrence (task, user, due
 * date):
 *   remind date = due date − (task.remind_days_before ?? the user's reminder_days_before)
 *   due when, in the household timezone, today > remind date, or today = remind date and the hour ≥ reminder_hour,
 *   and today ≤ due date (an overdue task is not reminded any more).
 * With a due time and an hour-based override (FB-006, D42): remind at (due date + due time) − N hours, still in the
 * household timezone, until the due date ends.
 * Recipients: private task → its creator; else the assignee; else every member. Users with notifications turned off
 * are skipped. Dates are household-local `YYYY-MM-DD`; times `HH:MM`; `today`, `hour` and `minute` come from
 * `localToday`/`localHour`/`localMinute`.
 */
import { addDays, daysBetween } from './recurrence'

/** Choices for "days before" (profile default and per-task override). 0 = on the due date. */
export const REMINDER_DAY_OPTIONS = [0, 1, 2, 3, 5, 7, 14, 30] as const
export const REMINDER_DAYS_MAX = 60
export const REMINDER_HOURS = Array.from({ length: 24 }, (_, hour) => hour)

export function reminderDaysLabel(days: number): string {
  if (days === 0) {
    return 'On the due date'
  }
  return days === 1 ? '1 day before' : `${days} days before`
}

/** Choices for "hours before" (tasks with a due time, FB-006). 0 = on due time. No 24: "1 day before" covers it. */
export const REMINDER_HOUR_OPTIONS = [0, 1, 2, 3, 6, 12] as const
export const REMINDER_HOURS_BEFORE_MAX = 48

/**
 * The job runs every 15 minutes. A reminder counted from a due time goes out on the last run at or before its time
 * (up to this many minutes early, never late): an 18:30 one at 18:30, an 18:20 one at 18:15.
 */
export const REMINDER_JOB_INTERVAL_MINUTES = 15

export function reminderHoursLabel(hours: number): string {
  if (hours === 0) {
    return 'On due time'
  }
  return hours === 1 ? '1 hour before' : `${hours} hours before`
}

/** 9 → "09:00". */
export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

const MINUTES_PER_DAY = 24 * 60

/** "18:30" / "18:30:00" → 1110 minutes after midnight; null for anything else. */
export function timeToMinutes(time: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(time)
  if (!match) {
    return null
  }
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null
}

/** 1110 → "18:30". */
export function formatMinutes(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** "18:30:00" (Postgres `time`) → "18:30"; null stays null. */
export function normalizeTime(time: string | null): string | null {
  const minutes = time === null ? null : timeToMinutes(time)
  return minutes === null ? null : formatMinutes(minutes)
}

/** The minute (0–59) of `now` in `timeZone`. */
export function localMinute(timeZone: string, now: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone, minute: 'numeric' }).format(now)) % 60
}

/** The hour (0–23) of `now` in `timeZone`. */
export function localHour(timeZone: string, now: Date = new Date()): number {
  const hour = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now)
  return Number(hour) % 24
}

export interface ReminderTask {
  id: string
  title: string
  /** Open tasks only: callers leave completed one-time tasks out. */
  dueDate: string | null
  /** Per-task override; null = the recipient's default. */
  remindDaysBefore: number | null
  /** Optional due time (`HH:MM`, household-local; FB-006). */
  dueTime?: string | null
  /** Hours before the due time (needs `dueTime`); when set it replaces the day-based timing. */
  remindHoursBefore?: number | null
  visibility: 'private' | 'shared'
  createdBy: string | null
  assignedTo: string | null
}

export interface ReminderMember {
  userId: string
  reminderDaysBefore: number
  reminderHour: number
  notificationsEnabled: boolean
  /** Daily reminders while a task is overdue (D43); default on. */
  overdueRemindersEnabled?: boolean
}

/** Who gets reminded about this task (members of its household, notifications on). Only tasks with a date. */
export function reminderRecipients(task: ReminderTask, members: readonly ReminderMember[]): ReminderMember[] {
  if (!task.dueDate) {
    return []
  }
  let recipients: ReminderMember[]
  if (task.visibility === 'private') {
    recipients = members.filter(m => m.userId === task.createdBy)
  } else if (task.assignedTo) {
    recipients = members.filter(m => m.userId === task.assignedTo)
  } else {
    recipients = [...members]
  }
  return recipients.filter(m => m.notificationsEnabled)
}

/** The local date this member is reminded about the task's current occurrence. */
export function reminderDate(task: ReminderTask & { dueDate: string }, member: ReminderMember): string {
  return reminderMoment(task, member).date
}

/** When (local date + minutes after midnight) the member is reminded: hours before the due time, or days before. */
export function reminderMoment(task: ReminderTask & { dueDate: string }, member: ReminderMember): { date: string, minute: number } {
  const dueMinutes = task.dueTime ? timeToMinutes(task.dueTime) : null
  if (dueMinutes !== null && task.remindHoursBefore != null) {
    const at = dueMinutes - task.remindHoursBefore * 60
    const dayShift = Math.floor(at / MINUTES_PER_DAY)
    return {
      date: addDays(task.dueDate, dayShift),
      minute: at - dayShift * MINUTES_PER_DAY,
    }
  }
  return {
    date: addDays(task.dueDate, -(task.remindDaysBefore ?? member.reminderDaysBefore)),
    minute: member.reminderHour * 60,
  }
}

/** Whether the reminder is due now (it may already have been sent: the job's reminder_log decides). */
export function isReminderDue(
  task: ReminderTask & { dueDate: string },
  member: ReminderMember,
  today: string,
  hour: number,
  minute = 0,
): boolean {
  if (today > task.dueDate) {
    return false
  }
  const at = reminderMoment(task, member)
  const now = hour * 60 + minute
  if (isTimedReminder(task)) {
    // Never late: due on the last job run at or before the moment (see REMINDER_JOB_INTERVAL_MINUTES).
    const elapsed = daysBetween(at.date, today) * MINUTES_PER_DAY + now - at.minute
    return elapsed > -REMINDER_JOB_INTERVAL_MINUTES
  }
  return today > at.date || (today === at.date && now >= at.minute)
}

/** Counted from the task's due time ("N hours before" / "on due time") rather than days before at an hour. */
function isTimedReminder(task: ReminderTask): boolean {
  return task.remindHoursBefore != null && task.dueTime != null && timeToMinutes(task.dueTime) !== null
}

export interface DueReminder {
  taskId: string
  userId: string
  dueDate: string
  title: string
  /** 0 = due today. */
  daysUntilDue: number
  /** Due time (`HH:MM`) if the task has one. */
  dueTime: string | null
  /** The task is reminded "on due time" (0 hours before). */
  onDueTime: boolean
}

/** Every (task, user) reminder that is due at `today`/`hour`/`minute` for one household. */
export function dueReminders(
  tasks: readonly ReminderTask[],
  members: readonly ReminderMember[],
  today: string,
  hour: number,
  minute = 0,
): DueReminder[] {
  const result: DueReminder[] = []
  for (const task of tasks) {
    const dueDate = task.dueDate
    if (!dueDate) {
      continue
    }
    for (const member of reminderRecipients(task, members)) {
      if (isReminderDue({ ...task, dueDate }, member, today, hour, minute)) {
        result.push({
          taskId: task.id,
          userId: member.userId,
          dueDate,
          title: task.title,
          daysUntilDue: daysBetween(today, dueDate),
          dueTime: normalizeTime(task.dueTime ?? null),
          onDueTime: task.remindHoursBefore === 0 && isTimedReminder(task),
        })
      }
    }
  }
  return result
}

/**
 * Notification text: title = the task, body = when it is due ("Due today at 18:00" with a due time; "Due now (18:30)"
 * for an "on due time" reminder).
 */
export function reminderMessage(title: string, daysUntilDue: number, dueTime: string | null = null, onDueTime = false): { title: string, body: string } {
  if (onDueTime && dueTime && daysUntilDue <= 0) {
    return {
      title,
      body: `Due now (${dueTime})`,
    }
  }
  let body: string
  if (daysUntilDue <= 0) {
    body = 'Due today'
  } else if (daysUntilDue === 1) {
    body = 'Due tomorrow'
  } else {
    body = `Due in ${daysUntilDue} days`
  }
  if (dueTime && daysUntilDue <= 1) {
    body += ` at ${dueTime}`
  }
  return {
    title,
    body,
  }
}

export interface UpcomingReminder {
  taskId: string
  title: string
  dueDate: string
  /** Local date and hour (and minute, for hour-based reminders) the reminder goes out. */
  remindOn: string
  hour: number
  minute: number
}

/**
 * The next reminders for one user (the /notifications list, NOTIF-009): their open dated tasks whose reminder is
 * today or later and whose due date has not passed, soonest first.
 */
export function upcomingReminders(tasks: readonly ReminderTask[], me: ReminderMember, today: string, limit = 10): UpcomingReminder[] {
  const list: UpcomingReminder[] = []
  for (const task of tasks) {
    const dueDate = task.dueDate
    if (!dueDate || dueDate < today || !reminderRecipients(task, [{ ...me, notificationsEnabled: true }]).length) {
      continue
    }
    const at = reminderMoment({ ...task, dueDate }, me)
    list.push({
      taskId: task.id,
      title: task.title,
      dueDate,
      remindOn: at.date < today ? today : at.date,
      hour: Math.floor(at.minute / 60),
      minute: at.minute % 60,
    })
  }
  return list
    .sort((a, b) => a.remindOn.localeCompare(b.remindOn)
      || a.hour * 60 + a.minute - (b.hour * 60 + b.minute)
      || a.dueDate.localeCompare(b.dueDate)
      || a.title.localeCompare(b.title))
    .slice(0, limit)
}

// ---------------------------------------------------------------------------------------------------------------------
// Overdue reminders (D43): while an open task is past due, each recipient (same rule as above, with overdue reminders
// on) is reminded once per local day at their reminder hour until it is completed. A task with a due time also gets
// one on the due date itself, an hour after that time (none if that would fall after midnight: the next morning's
// covers it). No catch-up for days the job missed. The job's reminder_log (kind 'overdue', one row per day) decides
// whether today's was already sent.
// ---------------------------------------------------------------------------------------------------------------------

/** Minutes after the due time before the same-day overdue reminder. */
export const OVERDUE_AFTER_DUE_TIME_MINUTES = 60

/** Whether this member's overdue reminder for the task is due now (on `today`). */
export function isOverdueReminderDue(
  task: ReminderTask & { dueDate: string },
  member: ReminderMember,
  today: string,
  hour: number,
  minute = 0,
): boolean {
  const now = hour * 60 + minute
  if (today > task.dueDate) {
    return now >= member.reminderHour * 60
  }
  if (today < task.dueDate) {
    return false
  }
  const dueMinutes = task.dueTime ? timeToMinutes(task.dueTime) : null
  if (dueMinutes === null) {
    return false
  }
  const at = dueMinutes + OVERDUE_AFTER_DUE_TIME_MINUTES
  return at < MINUTES_PER_DAY && now >= at
}

export interface DueOverdueReminder {
  taskId: string
  userId: string
  dueDate: string
  title: string
  /** 0 = due earlier today. */
  daysOverdue: number
  dueTime: string | null
  /** The local day this reminder is for (one per day). */
  remindOn: string
}

/** Every (task, user) overdue reminder due at `today`/`hour`/`minute` for one household. */
export function dueOverdueReminders(
  tasks: readonly ReminderTask[],
  members: readonly ReminderMember[],
  today: string,
  hour: number,
  minute = 0,
): DueOverdueReminder[] {
  const result: DueOverdueReminder[] = []
  for (const task of tasks) {
    const dueDate = task.dueDate
    if (!dueDate || dueDate > today) {
      continue
    }
    for (const member of reminderRecipients(task, members)) {
      if (member.overdueRemindersEnabled === false || !isOverdueReminderDue({ ...task, dueDate }, member, today, hour, minute)) {
        continue
      }
      result.push({
        taskId: task.id,
        userId: member.userId,
        dueDate,
        title: task.title,
        daysOverdue: daysBetween(dueDate, today),
        dueTime: normalizeTime(task.dueTime ?? null),
        remindOn: today,
      })
    }
  }
  return result
}

/** Overdue notification text: "Overdue: Water plants" / "Was due today at 09:00", "Was due yesterday", "N days overdue". */
export function overdueMessage(title: string, daysOverdue: number, dueTime: string | null = null): { title: string, body: string } {
  let body: string
  if (daysOverdue <= 0) {
    body = dueTime ? `Was due today at ${dueTime}` : 'Was due today'
  } else if (daysOverdue === 1) {
    body = 'Was due yesterday'
  } else {
    body = `${daysOverdue} days overdue`
  }
  return {
    title: `Overdue: ${title}`,
    body,
  }
}

