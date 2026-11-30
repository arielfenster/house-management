import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { addDays, localToday } from '../../shared/recurrence'
import {
  dueOverdueReminders,
  dueReminders,
  localHour,
  localMinute,
  normalizeTime,
  overdueMessage,
  reminderMessage,
  REMINDER_DAYS_MAX,
  type ReminderMember,
  type ReminderTask,
} from '../../shared/reminders'
import type { PushSender } from './push'

/**
 * The reminder run, every 15 minutes since FB-006 (POST /api/cron/reminders, docs/02-ARCHITECTURE.md "Notification processing", D6, D7).
 * Runs with the service role (the only such path, docs/04): it reads every household's open dated tasks, members and
 * preferences, finds the reminders due now in each household's timezone (shared/reminders.ts), and for each one
 * claims a reminder_log row (task, user, due date) BEFORE sending. The claim is an insert that ignores duplicates,
 * so overlapping runs can never send the same reminder twice; a crash after the claim loses that reminder instead
 * (accepted). Each of the user's devices gets the push; 404/410 subscriptions are deleted.
 */

export interface ReminderRunSummary {
  due: number
  claimed: number
  sent: number
  failed: number
  noDevices: number
  removedSubscriptions: number
}

type Admin = SupabaseClient<Database>

export async function processReminders(
  admin: Admin,
  sender: PushSender,
  options: { now?: Date, householdIds?: string[] } = {},
): Promise<ReminderRunSummary> {
  const now = options.now ?? new Date()
  const summary: ReminderRunSummary = {
    due: 0,
    claimed: 0,
    sent: 0,
    failed: 0,
    noDevices: 0,
    removedSubscriptions: 0,
  }

  let householdQuery = admin.from('households').select('id, timezone')
  if (options.householdIds) {
    householdQuery = householdQuery.in('id', options.householdIds)
  }
  const { data: households, error: householdError } = await householdQuery
  if (householdError) {
    throw new Error(`load households: ${householdError.message}`)
  }
  if (!households.length) {
    return summary
  }
  const householdIds = households.map(h => h.id)

  // Local dates are within a day of the UTC date; reminders reach at most REMINDER_DAYS_MAX days ahead.
  const utcToday = now.toISOString().slice(0, 10)
  const [{ data: members, error: memberError }, { data: tasks, error: taskError }] = await Promise.all([
    admin
      .from('household_members')
      .select('household_id, user_id')
      .in('household_id', householdIds),
    admin
      .from('tasks')
      .select('id, household_id, title, due_date, due_time, remind_days_before, remind_hours_before, visibility, created_by, assigned_to')
      .in('household_id', householdIds)
      // Open tasks only (completed one-time tasks are deleted, D40). Every overdue one (daily overdue reminders, D43)
      // and those due within the reminder reach.
      .is('completed_at', null)
      .not('due_date', 'is', null)
      .lte('due_date', addDays(utcToday, REMINDER_DAYS_MAX + 1)),
  ])
  if (memberError) {
    throw new Error(`load members: ${memberError.message}`)
  }
  if (taskError) {
    throw new Error(`load tasks: ${taskError.message}`)
  }
  // Preferences live on profiles (no foreign key from household_members, so a second query).
  const userIds = [...new Set((members ?? []).map(m => m.user_id))]
  const { data: profiles, error: profileError } = userIds.length
    ? await admin.from('profiles').select('id, reminder_days_before, reminder_hour, notifications_enabled, overdue_reminders_enabled').in('id', userIds)
    : { data: [], error: null }
  if (profileError) {
    throw new Error(`load profiles: ${profileError.message}`)
  }
  const profileById = new Map((profiles ?? []).map(p => [p.id, p]))

  const subscriptionsByUser = new Map<string, { id: string, endpoint: string, p256dh: string, auth: string }[]>()
  async function subscriptionsOf(userId: string) {
    const cached = subscriptionsByUser.get(userId)
    if (cached) {
      return cached
    }
    const { data } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId)
    const list = data ?? []
    subscriptionsByUser.set(userId, list)
    return list
  }

  /**
   * Claims and sends one reminder. A user with no device yet is skipped without a claim, so the reminder still goes
   * out if they turn notifications on before its window ends (e.g. a member enabling them after being assigned).
   */
  async function deliver(reminder: {
    taskId: string
    userId: string
    dueDate: string
    kind: 'upcoming' | 'overdue'
    remindOn: string
    message: { title: string, body: string }
  }) {
    const subscriptions = await subscriptionsOf(reminder.userId)
    if (!subscriptions.length) {
      summary.noDevices++
      return
    }
    const key = {
      task_id: reminder.taskId,
      user_id: reminder.userId,
      due_date: reminder.dueDate,
      kind: reminder.kind,
      remind_on: reminder.remindOn,
    }
    // Claim first: only the run whose insert succeeds sends.
    const { data: claimed, error: claimError } = await admin
      .from('reminder_log')
      .upsert(
        {
          ...key,
          status: 'sending',
        },
        { onConflict: 'task_id,user_id,due_date,kind,remind_on', ignoreDuplicates: true },
      )
      .select('task_id')
    if (claimError || !claimed?.length) {
      return
    }
    summary.claimed++

    let delivered = 0
    let lastError = ''
    for (const subscription of subscriptions) {
      const result = await sender(subscription, {
        ...reminder.message,
        url: `/tasks?task=${reminder.taskId}`,
        tag: `task-${reminder.taskId}-${reminder.kind}-${reminder.remindOn}`,
      })
      if (result.ok) {
        delivered++
        continue
      }
      lastError = result.error
      if (result.gone) {
        await admin.from('push_subscriptions').delete().eq('id', subscription.id)
        subscriptionsByUser.set(reminder.userId, (subscriptionsByUser.get(reminder.userId) ?? []).filter(s => s.id !== subscription.id))
        summary.removedSubscriptions++
      } else {
        await admin.from('push_subscriptions').update({ last_error_at: new Date().toISOString() }).eq('id', subscription.id)
      }
    }
    if (delivered) {
      summary.sent++
      await admin.from('reminder_log').update({ status: 'sent', sent_at: new Date().toISOString() }).match(key)
    } else {
      summary.failed++
      await admin.from('reminder_log').update({ status: 'failed', error: lastError.slice(0, 1000) || 'not delivered' }).match(key)
    }
  }

  for (const household of households) {
    const householdMembers: ReminderMember[] = (members ?? [])
      .filter(m => m.household_id === household.id && profileById.has(m.user_id))
      .map((m) => {
        const profile = profileById.get(m.user_id)!
        return {
          userId: m.user_id,
          reminderDaysBefore: profile.reminder_days_before,
          reminderHour: profile.reminder_hour,
          notificationsEnabled: profile.notifications_enabled,
          overdueRemindersEnabled: profile.overdue_reminders_enabled,
        }
      })
    const householdTasks: ReminderTask[] = (tasks ?? [])
      .filter(t => t.household_id === household.id)
      .map(t => ({
        id: t.id,
        title: t.title,
        dueDate: t.due_date,
        remindDaysBefore: t.remind_days_before,
        dueTime: normalizeTime(t.due_time),
        remindHoursBefore: t.remind_hours_before,
        visibility: t.visibility === 'private' ? 'private' : 'shared',
        createdBy: t.created_by,
        assignedTo: t.assigned_to,
      }))
    const due = dueReminders(
      householdTasks,
      householdMembers,
      localToday(household.timezone, now),
      localHour(household.timezone, now),
      localMinute(household.timezone, now),
    )
    const overdue = dueOverdueReminders(
      householdTasks,
      householdMembers,
      localToday(household.timezone, now),
      localHour(household.timezone, now),
      localMinute(household.timezone, now),
    )
    summary.due += due.length + overdue.length

    for (const reminder of due) {
      await deliver({
        taskId: reminder.taskId,
        userId: reminder.userId,
        dueDate: reminder.dueDate,
        kind: 'upcoming',
        remindOn: reminder.dueDate,
        message: reminderMessage(reminder.title, reminder.daysUntilDue, reminder.dueTime, reminder.onDueTime),
      })
    }
    for (const reminder of overdue) {
      await deliver({
        taskId: reminder.taskId,
        userId: reminder.userId,
        dueDate: reminder.dueDate,
        kind: 'overdue',
        remindOn: reminder.remindOn,
        message: overdueMessage(reminder.title, reminder.daysOverdue, reminder.dueTime),
      })
    }
  }
  return summary
}
