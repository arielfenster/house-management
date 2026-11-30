// NOTIF-001: push_subscriptions (own rows only; writes through save_push_subscription, which takes an endpoint over
// from another account) and reminder_log (no client access). docs/04-AUTHORIZATION.md test 9.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminClient, anonClient, cleanup, createTask, createWorld, isoDate, type TestUser, type World } from '../helpers'

let w: World

function endpoint(): string {
  return `https://push.example.com/send/${randomUUID()}`
}

function save(user: TestUser, url: string, ua = 'test') {
  return user.client.rpc('save_push_subscription', { p_endpoint: url, p_p256dh: 'BPkey', p_auth: 'authsecret', p_user_agent: ua })
}

beforeAll(async () => {
  w = await createWorld()
})
afterAll(async () => {
  await adminClient().from('push_subscriptions').delete().in('user_id', [w.a1.id, w.a2.id, w.b1.id])
  await cleanup()
})

describe('push_subscriptions', () => {
  it('a user registers a device and sees only their own subscriptions (test 9)', async () => {
    const url = endpoint()
    expect((await save(w.a1, url)).error).toBeNull()
    expect((await w.a1.client.from('push_subscriptions').select('endpoint, user_id').eq('endpoint', url)).data).toEqual([{ endpoint: url, user_id: w.a1.id }])
    expect((await w.a2.client.from('push_subscriptions').select('id').eq('endpoint', url)).data).toEqual([])
    expect((await w.b1.client.from('push_subscriptions').select('id').eq('endpoint', url)).data).toEqual([])
    expect((await anonClient().from('push_subscriptions').select('id')).error).not.toBeNull()
  })

  it('saving again refreshes the same row', async () => {
    const url = endpoint()
    const first = await save(w.a1, url, 'old')
    const second = await save(w.a1, url, 'new')
    expect(second.data).toBe(first.data)
    const { data } = await adminClient().from('push_subscriptions').select('user_agent').eq('endpoint', url)
    expect(data).toEqual([{ user_agent: 'new' }])
  })

  it('another account on the same device takes the endpoint over', async () => {
    const url = endpoint()
    await save(w.a1, url)
    await save(w.b1, url)
    const { data } = await adminClient().from('push_subscriptions').select('user_id').eq('endpoint', url)
    expect(data).toEqual([{ user_id: w.b1.id }])
  })

  it('no direct insert or update; delete only own rows', async () => {
    const url = endpoint()
    expect((await w.a1.client.from('push_subscriptions').insert({ endpoint: url, p256dh: 'x', auth: 'y' })).error?.code).toBe('42501')
    await save(w.a1, url)
    expect((await w.a1.client.from('push_subscriptions').update({ p256dh: 'z' }).eq('endpoint', url)).error?.code).toBe('42501')
    expect((await w.a2.client.from('push_subscriptions').delete().eq('endpoint', url).select()).data).toEqual([])
    expect((await w.a1.client.from('push_subscriptions').delete().eq('endpoint', url).select()).data).toHaveLength(1)
  })

  it('rejects bad subscriptions and anonymous callers', async () => {
    expect((await w.a1.client.rpc('save_push_subscription', { p_endpoint: 'http://insecure.example.com/x', p_p256dh: 'k', p_auth: 'a' })).error?.message).toBe('invalid_subscription')
    expect((await w.a1.client.rpc('save_push_subscription', { p_endpoint: endpoint(), p_p256dh: '', p_auth: 'a' })).error?.message).toBe('invalid_subscription')
    expect((await anonClient().rpc('save_push_subscription', { p_endpoint: endpoint(), p_p256dh: 'k', p_auth: 'a' })).error).not.toBeNull()
  })
})

describe('reminder_log', () => {
  it('clients cannot read or write it (test 9)', async () => {
    const taskId = await createTask(w.a1, w.householdA, { kind: 'recurring', recurrence_unit: 'week', recurrence_interval: 1, due_date: isoDate(3) })
    const { error: adminError } = await adminClient().from('reminder_log').insert({ task_id: taskId, user_id: w.a1.id, due_date: isoDate(3), remind_on: isoDate(3), status: 'sent' })
    expect(adminError).toBeNull()
    expect((await w.a1.client.from('reminder_log').select('task_id')).error?.code).toBe('42501')
    expect((await w.a1.client.from('reminder_log').insert({ task_id: taskId, user_id: w.a1.id, due_date: isoDate(4), remind_on: isoDate(4) })).error?.code).toBe('42501')
    expect((await anonClient().from('reminder_log').select('task_id')).error).not.toBeNull()
  })

  it('the primary key allows one row per task, user, due date, kind and day', async () => {
    const taskId = await createTask(w.a1, w.householdA, { kind: 'recurring', recurrence_unit: 'week', recurrence_interval: 1, due_date: isoDate(5) })
    const row = { task_id: taskId, user_id: w.a2.id, due_date: isoDate(5), remind_on: isoDate(5) }
    expect((await adminClient().from('reminder_log').insert(row)).error).toBeNull()
    expect((await adminClient().from('reminder_log').insert(row)).error?.code).toBe('23505')
    expect((await adminClient().from('reminder_log').insert({ ...row, due_date: isoDate(12), remind_on: isoDate(12) })).error).toBeNull()
    // Overdue reminders (D43): one per day for the same occurrence.
    const overdue = { ...row, kind: 'overdue', remind_on: isoDate(6) }
    expect((await adminClient().from('reminder_log').insert(overdue)).error).toBeNull()
    expect((await adminClient().from('reminder_log').insert({ ...overdue, remind_on: isoDate(7) })).error).toBeNull()
    expect((await adminClient().from('reminder_log').insert(overdue)).error?.code).toBe('23505')
  })
})
