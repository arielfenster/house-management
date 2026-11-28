// GIFT-002: RLS and integrity for gift_cards, the spend_gift_card RPC (validation, exact-zero delete,
// concurrent spends) and gift-card attachments in the `household-files` bucket.
// docs/04-AUTHORIZATION.md "Gift cards": household-shared (D30), any member reads, edits, spends and deletes;
// insert requires created_by = auth.uid(); household_id/created_by/balance_updated_at are not client-writable.
// Test list: 1 (isolation), 6 (spoofed household_id / created_by), 11 (gift cards).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Database } from '../../../types/database.types'
import { adminClient, anonClient, cleanup, createWorld, type TestUser, type World } from '../helpers'

type GiftCardInsert = Database['public']['Tables']['gift_cards']['Insert']

const BUCKET = 'household-files'
/** A well-formed ciphertext (`v1:<iv>:<tag>:<data>`); the DB only checks the shape. */
const CIPHERTEXT = 'v1:aXYxMjM0NTY3ODkw:dGFnMTIzNDU2Nzg5MDEy:Y2lwaGVydGV4dA'

let w: World

async function addCard(user: TestUser, householdId: string, fields: Partial<GiftCardInsert> = {}): Promise<string> {
  const id = randomUUID()
  const { error } = await user.client.from('gift_cards').insert({
    id,
    household_id: householdId,
    merchant: 'Shufersal',
    access_type: 'code',
    current_balance: 100,
    ...fields,
  })
  if (error) {
    throw new Error(`gift_cards insert failed: ${error.message}`)
  }
  return id
}

async function balanceOf(id: string): Promise<number | null | undefined> {
  const { data } = await adminClient().from('gift_cards').select('current_balance').eq('id', id).maybeSingle()
  return data === null ? undefined : data.current_balance
}

function spend(user: TestUser, id: string, amount: number) {
  return user.client.rpc('spend_gift_card', { p_id: id, p_amount: amount })
}

beforeAll(async () => {
  w = await createWorld()
})
afterAll(async () => {
  const admin = adminClient()
  for (const hid of [w.householdA, w.householdB]) {
    const { data: folders } = await admin.storage.from(BUCKET).list(hid)
    for (const folder of folders ?? []) {
      const { data: objects } = await admin.storage.from(BUCKET).list(`${hid}/${folder.name}`)
      const paths = (objects ?? []).map(o => `${hid}/${folder.name}/${o.name}`)
      if (paths.length) {
        await admin.storage.from(BUCKET).remove(paths)
      }
    }
  }
  await cleanup()
})

describe('gift_cards rows', () => {
  it('A2 reads and edits a card A1 added; created_by, currency and balance_updated_at come from the database', async () => {
    const id = await addCard(w.a1, w.householdA, { merchant: 'שופרסל' })
    const read = await w.a2.client.from('gift_cards').select('merchant, created_by, currency, balance_updated_at').eq('id', id).single()
    expect(read.data?.merchant).toBe('שופרסל')
    expect(read.data?.created_by).toBe(w.a1.id)
    expect(read.data?.currency).toBe('ILS')
    expect(read.data?.balance_updated_at).not.toBeNull()
    const edited = await w.a2.client.from('gift_cards').update({ name: 'Birthday voucher', expires_on: '2027-01-31' }).eq('id', id).select('name, expires_on')
    expect(edited.data).toEqual([{ name: 'Birthday voucher', expires_on: '2027-01-31' }])
  })

  it('balance_updated_at is null for an unknown balance and moves only when the balance changes', async () => {
    const id = await addCard(w.a1, w.householdA, { current_balance: null })
    const first = await adminClient().from('gift_cards').select('balance_updated_at').eq('id', id).single()
    expect(first.data?.balance_updated_at).toBeNull()

    await w.a1.client.from('gift_cards').update({ current_balance: 50 }).eq('id', id)
    const second = await adminClient().from('gift_cards').select('balance_updated_at').eq('id', id).single()
    expect(second.data?.balance_updated_at).not.toBeNull()

    await w.a1.client.from('gift_cards').update({ merchant: 'Renamed' }).eq('id', id)
    const third = await adminClient().from('gift_cards').select('balance_updated_at').eq('id', id).single()
    expect(third.data?.balance_updated_at).toBe(second.data?.balance_updated_at)
  })

  it('household_id, created_by and balance_updated_at are not client-writable', async () => {
    const id = await addCard(w.a1, w.householdA)
    expect((await w.a1.client.from('gift_cards').update({ household_id: w.householdB }).eq('id', id)).error?.code).toBe('42501')
    expect((await w.a1.client.from('gift_cards').update({ created_by: w.a2.id }).eq('id', id)).error?.code).toBe('42501')
    expect((await w.a1.client.from('gift_cards').update({ balance_updated_at: '2020-01-01T00:00:00Z' }).eq('id', id)).error?.code).toBe('42501')
  })

  it('B1 and anon cannot read, edit or delete household A cards (test 1)', async () => {
    const id = await addCard(w.a1, w.householdA)
    expect((await w.b1.client.from('gift_cards').select('id').eq('id', id)).data).toEqual([])
    expect((await anonClient().from('gift_cards').select('id').eq('id', id)).error?.code).toBe('42501')
    expect((await w.b1.client.from('gift_cards').update({ merchant: 'x' }).eq('id', id).select()).data).toEqual([])
    expect((await w.b1.client.from('gift_cards').delete().eq('id', id).select()).data).toEqual([])
    expect(await balanceOf(id)).toBe(100)
  })

  it('rejects spoofed household_id and created_by (test 6)', async () => {
    const intoA = await w.b1.client.from('gift_cards').insert({ household_id: w.householdA, merchant: 'x', access_type: 'code' })
    expect(intoA.error?.code).toBe('42501')
    const asOther = await w.a1.client.from('gift_cards').insert({ household_id: w.householdA, merchant: 'x', access_type: 'code', created_by: w.a2.id })
    expect(asOther.error?.code).toBe('42501')
  })

  it('enforces the column checks', async () => {
    const base = { household_id: w.householdA, merchant: 'IKEA', access_type: 'barcode' }
    const insert = (fields: Partial<GiftCardInsert>) => w.a1.client.from('gift_cards').insert({ ...base, ...fields })
    expect((await insert({ merchant: '  ' })).error?.code).toBe('23514')
    expect((await insert({ access_type: 'coupon' })).error?.code).toBe('23514')
    expect((await insert({ current_balance: 0 })).error?.code).toBe('23514')
    expect((await insert({ current_balance: -1 })).error?.code).toBe('23514')
    expect((await insert({ currency: 'ils' })).error?.code).toBe('23514')
    expect((await insert({ website_url: 'javascript:alert(1)' })).error?.code).toBe('23514')
    expect((await insert({ instructions: '' })).error?.code).toBe('23514')
    // No plaintext secrets: only the ciphertext shape is accepted.
    expect((await insert({ code_secret: '1234-5678-9012' })).error?.code).toBe('23514')
    expect((await insert({ pin_secret: '1234' })).error?.code).toBe('23514')
    expect((await insert({ code_secret: CIPHERTEXT, pin_secret: CIPHERTEXT })).error).toBeNull()
    // Two decimals: numeric(12,2) rounds, the app never sends more (the RPC rejects them).
    const rounded = await insert({ current_balance: 10.005 }).select('current_balance').single()
    expect(rounded.data?.current_balance).toBe(10.01)
  })

  it('attachment columns go together and the path must be under the card\'s own household and id', async () => {
    const id = await addCard(w.a1, w.householdA)
    const attachment = (path: string) => ({
      attachment_path: path,
      attachment_name: 'voucher.png',
      attachment_mime: 'image/png',
      attachment_size: 10,
    })
    const update = (fields: Partial<GiftCardInsert>) => w.a1.client.from('gift_cards').update(fields).eq('id', id)
    expect((await update({ attachment_path: `${w.householdA}/${id}/a.png` })).error?.code).toBe('23514')
    expect((await update(attachment(`${w.householdB}/${id}/a.png`))).error?.code).toBe('23514')
    expect((await update(attachment(`${w.householdA}/${randomUUID()}/a.png`))).error?.code).toBe('23514')
    expect((await update(attachment(`${w.householdA}/${id}/x/a.png`))).error?.code).toBe('23514')
    expect((await update({ ...attachment(`${w.householdA}/${id}/a.txt`), attachment_mime: 'text/plain' })).error?.code).toBe('23514')
    expect((await update(attachment(`${w.householdA}/${id}/a.png`))).error).toBeNull()
  })
})

describe('spend_gift_card', () => {
  it('subtracts exactly, as any member', async () => {
    const id = await addCard(w.a1, w.householdA, { current_balance: 100 })
    const result = await spend(w.a2, id, 30.1)
    expect(result.error).toBeNull()
    expect(result.data).toEqual([{ remaining: 69.9, deleted: false, attachment_path: null }])
    expect(await balanceOf(id)).toBe(69.9)
  })

  it('rejects invalid amounts, overspending and unknown balances', async () => {
    const id = await addCard(w.a1, w.householdA, { current_balance: 50 })
    for (const amount of [0, -5, 1.234, 10_000_000_000]) {
      expect((await spend(w.a1, id, amount)).error?.message).toBe('invalid_amount')
    }
    expect((await spend(w.a1, id, 50.01)).error?.message).toBe('insufficient_balance')
    const unknown = await addCard(w.a1, w.householdA, { current_balance: null })
    expect((await spend(w.a1, unknown, 1)).error?.message).toBe('balance_unknown')
    expect(await balanceOf(id)).toBe(50)
  })

  it('B1, anon and unknown ids get gift_card_not_found / no access', async () => {
    const id = await addCard(w.a1, w.householdA)
    expect((await spend(w.b1, id, 1)).error?.message).toBe('gift_card_not_found')
    expect((await spend(w.a1, randomUUID(), 1)).error?.message).toBe('gift_card_not_found')
    expect((await anonClient().rpc('spend_gift_card', { p_id: id, p_amount: 1 })).error).not.toBeNull()
    expect(await balanceOf(id)).toBe(100)
  })

  it('spending the exact balance deletes the card and returns its attachment path', async () => {
    const id = await addCard(w.a1, w.householdA, { current_balance: 25.5 })
    const path = `${w.householdA}/${id}/voucher.png`
    await w.a1.client.from('gift_cards').update({
      attachment_path: path,
      attachment_name: 'voucher.png',
      attachment_mime: 'image/png',
      attachment_size: 10,
    }).eq('id', id)
    const result = await spend(w.a2, id, 25.5)
    expect(result.data).toEqual([{ remaining: 0, deleted: true, attachment_path: path }])
    expect(await balanceOf(id)).toBeUndefined()
  })

  it('concurrent spends never overspend (repeated)', async () => {
    for (let round = 0; round < 5; round++) {
      const id = await addCard(w.a1, w.householdA, { current_balance: 70 })
      const results = await Promise.all([spend(w.a1, id, 40), spend(w.a2, id, 40)])
      const ok = results.filter(r => !r.error)
      const failed = results.filter(r => r.error)
      expect(ok).toHaveLength(1)
      expect(failed.map(r => r.error?.message)).toEqual(['insufficient_balance'])
      expect(await balanceOf(id)).toBe(30)
    }
  })

  it('concurrent exact spends delete once (repeated)', async () => {
    for (let round = 0; round < 5; round++) {
      const id = await addCard(w.a1, w.householdA, { current_balance: 20 })
      const results = await Promise.all([spend(w.a1, id, 20), spend(w.a2, id, 20)])
      expect(results.filter(r => r.data?.[0]?.deleted)).toHaveLength(1)
      expect(results.filter(r => r.error).map(r => r.error?.message)).toEqual(['gift_card_not_found'])
      expect(await balanceOf(id)).toBeUndefined()
    }
  })

  it('concurrent partial spends both apply', async () => {
    const id = await addCard(w.a1, w.householdA, { current_balance: 100 })
    const results = await Promise.all([spend(w.a1, id, 30), spend(w.a2, id, 45.25)])
    expect(results.every(r => !r.error)).toBe(true)
    expect(await balanceOf(id)).toBe(24.75)
  })
})

describe('attachments in household-files', () => {
  it('A2 can sign A1\'s card attachment; B1 and anon cannot', async () => {
    const id = await addCard(w.a1, w.householdA)
    const path = `${w.householdA}/${id}/${randomUUID()}.png`
    const uploaded = await w.a1.client.storage.from(BUCKET).upload(path, new Blob([new Uint8Array(10)], { type: 'image/png' }), { contentType: 'image/png' })
    expect(uploaded.error).toBeNull()
    const signed = await w.a2.client.storage.from(BUCKET).createSignedUrl(path, 60)
    expect(signed.error).toBeNull()
    expect((await fetch(signed.data!.signedUrl)).status).toBe(200)
    expect((await w.b1.client.storage.from(BUCKET).createSignedUrl(path, 60)).error).not.toBeNull()
    expect((await anonClient().storage.from(BUCKET).createSignedUrl(path, 60)).error).not.toBeNull()
    // Removing it as B1 is a no-op; as A2 it works (cleanup after a delete).
    await w.b1.client.storage.from(BUCKET).remove([path])
    expect((await w.a2.client.storage.from(BUCKET).createSignedUrl(path, 60)).error).toBeNull()
    const removed = await w.a2.client.storage.from(BUCKET).remove([path])
    expect(removed.data).toHaveLength(1)
  })

  it('B1 cannot upload under a household A card', async () => {
    const id = await addCard(w.a1, w.householdA)
    const path = `${w.householdA}/${id}/${randomUUID()}.png`
    const uploaded = await w.b1.client.storage.from(BUCKET).upload(path, new Blob([new Uint8Array(10)], { type: 'image/png' }), { contentType: 'image/png' })
    expect(uploaded.error).not.toBeNull()
  })
})
