// NOTIF-007: server/utils/reminders.ts (the logic behind POST /api/cron/reminders) against the local database with a
// fake push sender: who gets reminded, claim-then-send dedup (also with two overlapping runs), dead subscriptions.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { processReminders } from '../../../server/utils/reminders'
import type { PushPayload } from '../../../shared/push-payload'
import type { PushResult, PushSender, PushTarget } from '../../../server/utils/push'
import { adminClient, cleanup, createTask, createWorld, isoDate, type World } from '../helpers'

let w: World

interface Sent {
  endpoint: string
  payload: PushPayload
}

/** Records every push; endpoints listed in `responses` answer with that result instead of success. */
function fakeSender(responses: Record<string, PushResult> = {}): { sender: PushSender, sent: Sent[] } {
  const sent: Sent[] = []
  const sender: PushSender = async (target: PushTarget, payload: PushPayload) => {
    sent.push({ endpoint: target.endpoint, payload })
    return responses[target.endpoint] ?? { ok: true }
  }
  return {
    sender,
    sent,
  }
}

async function subscribe(userId: string): Promise<string> {
  const endpoint = `https://push.example.com/${randomUUID()}`
  const { error } = await adminClient().from('push_subscriptions').insert({ user_id: userId, endpoint, p256dh: 'BPkey', auth: 'secret' })
  if (error) {
    throw new Error(`subscribe failed: ${error.message}`)
  }
  return endpoint
}

/** A repeating task due tomorrow (UTC household): with the default "1 day before", its reminder is due today. */
function repeating(fields: Record<string, unknown> = {}) {
  return createTask(w.a1, w.householdA, { kind: 'recurring', recurrence_unit: 'week', recurrence_interval: 1, due_date: isoDate(1), ...fields })
}

async function logStatus(taskId: string, userId: string, kind: 'upcoming' | 'overdue' = 'upcoming'): Promise<string | undefined> {
  const { data } = await adminClient().from('reminder_log').select('status').eq('task_id', taskId).eq('user_id', userId).eq('kind', kind).maybeSingle()
  return data?.status
}

function run(sender: PushSender) {
  return processReminders(adminClient(), sender, { householdIds: [w.householdA, w.householdB] })
}

let a1Endpoint: string
let a2Endpoint: string

beforeAll(async () => {
  w = await createWorld()
  // Reminder hour 0: today's reminders are due whatever time the tests run.
  await adminClient().from('profiles').update({ reminder_hour: 0, reminder_days_before: 1 }).in('id', [w.a1.id, w.a2.id, w.b1.id])
  a1Endpoint = await subscribe(w.a1.id)
  a2Endpoint = await subscribe(w.a2.id)
})
beforeEach(async () => {
  // Each test starts from a clean task list and log (household A).
  await adminClient().from('tasks').delete().eq('household_id', w.householdA)
})
afterAll(async () => {
  await adminClient().from('push_subscriptions').delete().in('user_id', [w.a1.id, w.a2.id, w.b1.id])
  await cleanup()
})

describe('processReminders', () => {
  it('reminds every member once per occurrence; a second run sends nothing', async () => {
    const taskId = await repeating({ title: 'Clean AC filters' })
    const first = fakeSender()
    const summary = await run(first.sender)
    expect(summary).toMatchObject({ claimed: 2, sent: 2 })
    expect(first.sent.map(s => s.endpoint).sort()).toEqual([a1Endpoint, a2Endpoint].sort())
    expect(first.sent[0]!.payload).toEqual({
      title: 'Clean AC filters',
      body: 'Due tomorrow',
      url: `/tasks?task=${taskId}`,
      tag: `task-${taskId}-upcoming-${isoDate(1)}`,
    })
    expect(await logStatus(taskId, w.a1.id)).toBe('sent')

    const second = fakeSender()
    expect((await run(second.sender)).claimed).toBe(0)
    expect(second.sent).toEqual([])
  })

  it('two overlapping runs send each reminder exactly once', async () => {
    await repeating()
    await repeating({ title: 'Water plants' })
    const shared = fakeSender()
    const [x, y] = await Promise.all([run(shared.sender), run(shared.sender)])
    expect(x.claimed + y.claimed).toBe(4)
    expect(shared.sent).toHaveLength(4)
    expect(new Set(shared.sent.map(s => `${s.endpoint} ${s.payload.tag}`)).size).toBe(4)
  })

  it('reminds about an open one-time task with a due date (NOTIF-012)', async () => {
    const taskId = await createTask(w.a1, w.householdA, { kind: 'one_time', title: 'Call the plumber', due_date: isoDate(1), assigned_to: w.a1.id })
    const result = fakeSender()
    await run(result.sender)
    expect(result.sent.map(s => s.endpoint)).toEqual([a1Endpoint])
    expect(result.sent[0]!.payload).toMatchObject({ title: 'Call the plumber', body: 'Due tomorrow' })
    expect(await logStatus(taskId, w.a1.id)).toBe('sent')
  })

  it('a new due date is a new occurrence and reminds again', async () => {
    const taskId = await repeating()
    await run(fakeSender().sender)
    await adminClient().from('tasks').update({ due_date: isoDate(0) }).eq('id', taskId)
    const again = fakeSender()
    await run(again.sender)
    expect(again.sent).toHaveLength(2)
    expect(again.sent[0]!.payload.body).toBe('Due today')
  })

  it('assignee only; members with reminders off, completed one-time and not-yet-due tasks are skipped', async () => {
    const assigned = await repeating({ assigned_to: w.a2.id })
    const done = await createTask(w.a1, w.householdA, { kind: 'one_time', due_date: isoDate(1) })
    await adminClient().from('tasks').update({ completed_at: new Date().toISOString() }).eq('id', done)
    await repeating({ due_date: isoDate(5) })
    const result = fakeSender()
    await run(result.sender)
    expect(result.sent.map(s => s.endpoint)).toEqual([a2Endpoint])
    expect(await logStatus(assigned, w.a2.id)).toBe('sent')

    await adminClient().from('tasks').delete().eq('household_id', w.householdA)
    await adminClient().from('profiles').update({ notifications_enabled: false }).eq('id', w.a2.id)
    try {
      await repeating()
      const muted = fakeSender()
      await run(muted.sender)
      expect(muted.sent.map(s => s.endpoint)).toEqual([a1Endpoint])
    } finally {
      await adminClient().from('profiles').update({ notifications_enabled: true }).eq('id', w.a2.id)
    }
  })

  it('the per-task override decides the reminder date', async () => {
    await repeating({ due_date: isoDate(7), remind_days_before: 7 })
    await repeating({ due_date: isoDate(1), remind_days_before: 0 })
    const result = fakeSender()
    await run(result.sender)
    expect(result.sent.map(s => s.payload.body)).toEqual(['Due in 7 days', 'Due in 7 days'])
  })

  it('hours before a due time (FB-006): sent once that time has come, with the time in the message', async () => {
    // A task due 18:30 tomorrow (UTC household), reminded 3 hours before → 15:30 tomorrow.
    const due = isoDate(1)
    await repeating({ due_date: due, due_time: '18:30', remind_hours_before: 3 })
    const early = fakeSender()
    await processReminders(adminClient(), early.sender, { householdIds: [w.householdA], now: new Date(`${due}T15:15:00Z`) })
    expect(early.sent).toEqual([])
    const onTime = fakeSender()
    await processReminders(adminClient(), onTime.sender, { householdIds: [w.householdA], now: new Date(`${due}T15:30:00Z`) })
    expect(onTime.sent.map(s => s.payload.body)).toEqual(['Due today at 18:30', 'Due today at 18:30'])
  })

  it('on due time: sent on the last run at or before it ("Due now")', async () => {
    const due = isoDate(1)
    await repeating({ due_date: due, due_time: '18:20', remind_hours_before: 0 })
    const before = fakeSender()
    await processReminders(adminClient(), before.sender, { householdIds: [w.householdA], now: new Date(`${due}T18:00:00Z`) })
    expect(before.sent).toEqual([])
    const run1815 = fakeSender()
    await processReminders(adminClient(), run1815.sender, { householdIds: [w.householdA], now: new Date(`${due}T18:15:00Z`) })
    expect(run1815.sent.map(s => s.payload.body)).toEqual(['Due now (18:20)', 'Due now (18:20)'])
  })

  it('a due time needs a due date; hour reminders need a due time and stay within 0–48', async () => {
    const base = { household_id: w.householdA, title: 'Book the plumber', kind: 'one_time' }
    expect((await w.a1.client.from('tasks').insert({ ...base, due_time: '10:00' })).error?.code).toBe('23514')
    expect((await w.a1.client.from('tasks').insert({ ...base, due_date: isoDate(2), remind_hours_before: 3 })).error?.code).toBe('23514')
    expect((await w.a1.client.from('tasks').insert({ ...base, due_date: isoDate(2), due_time: '10:00', remind_hours_before: 49 })).error?.code).toBe('23514')
    expect((await w.a1.client.from('tasks').insert({ ...base, due_date: isoDate(2), due_time: '10:00', remind_hours_before: 3 })).error).toBeNull()
    expect((await w.a1.client.from('tasks').insert({ ...base, due_date: isoDate(2), due_time: '10:00', remind_hours_before: 0 })).error).toBeNull()
    expect((await w.a1.client.from('tasks').insert({ ...base, due_date: isoDate(2), due_time: '10:00', remind_hours_before: -1 })).error?.code).toBe('23514')
  })

  it('a private task reminds only its creator', async () => {
    await repeating({ visibility: 'private' })
    const result = fakeSender()
    await run(result.sender)
    expect(result.sent.map(s => s.endpoint)).toEqual([a1Endpoint])
  })

  it('deletes gone subscriptions, records failures and users without devices', async () => {
    const gone = await subscribe(w.a1.id)
    const taskId = await repeating()
    const result = fakeSender({
      [gone]: { ok: false, gone: true, error: '410: Gone' },
      [a2Endpoint]: { ok: false, gone: false, error: '500: push service down' },
    })
    const summary = await run(result.sender)
    expect(summary).toMatchObject({ sent: 1, failed: 1, removedSubscriptions: 1 })
    expect((await adminClient().from('push_subscriptions').select('id').eq('endpoint', gone)).data).toEqual([])
    expect(await logStatus(taskId, w.a1.id)).toBe('sent')
    expect(await logStatus(taskId, w.a2.id)).toBe('failed')
    const { data: a2Sub } = await adminClient().from('push_subscriptions').select('last_error_at').eq('endpoint', a2Endpoint).single()
    expect(a2Sub?.last_error_at).not.toBeNull()

    // B1 has no device: nothing sent and nothing claimed, so turning notifications on later the same day still
    // delivers it (e.g. a member who enables them after being assigned a task).
    const bTask = await createTask(w.b1, w.householdB, { kind: 'recurring', recurrence_unit: 'week', recurrence_interval: 1, due_date: isoDate(1) })
    const bRun = fakeSender()
    expect((await run(bRun.sender)).noDevices).toBe(1)
    expect(await logStatus(bTask, w.b1.id)).toBeUndefined()
    const bEndpoint = await subscribe(w.b1.id)
    try {
      const later = fakeSender()
      await run(later.sender)
      expect(later.sent.map(s => s.endpoint)).toEqual([bEndpoint])
      expect(await logStatus(bTask, w.b1.id)).toBe('sent')
    } finally {
      await adminClient().from('push_subscriptions').delete().eq('endpoint', bEndpoint)
    }
  })

  it('overdue (D43): reminded once a day until completed; members can turn it off', async () => {
    const taskId = await repeating({ title: 'Water plants', due_date: isoDate(-2) })
    const today = fakeSender()
    await run(today.sender)
    expect(today.sent.map(s => s.endpoint).sort()).toEqual([a1Endpoint, a2Endpoint].sort())
    expect(today.sent[0]!.payload).toMatchObject({ title: 'Overdue: Water plants', body: '2 days overdue' })
    expect(await logStatus(taskId, w.a1.id, 'overdue')).toBe('sent')

    // Again the same day: nothing. The next day: again (a fixed "now" one day later).
    const again = fakeSender()
    await run(again.sender)
    expect(again.sent).toEqual([])
    const tomorrow = fakeSender()
    await processReminders(adminClient(), tomorrow.sender, { householdIds: [w.householdA], now: new Date(`${isoDate(1)}T12:00:00Z`) })
    expect(tomorrow.sent.map(s => s.payload.body)).toEqual(['3 days overdue', '3 days overdue'])

    // A2 turns overdue reminders off.
    await adminClient().from('profiles').update({ overdue_reminders_enabled: false }).eq('id', w.a2.id)
    try {
      const later = fakeSender()
      await processReminders(adminClient(), later.sender, { householdIds: [w.householdA], now: new Date(`${isoDate(2)}T12:00:00Z`) })
      expect(later.sent.map(s => s.endpoint)).toEqual([a1Endpoint])
    } finally {
      await adminClient().from('profiles').update({ overdue_reminders_enabled: true }).eq('id', w.a2.id)
    }
  })
})
