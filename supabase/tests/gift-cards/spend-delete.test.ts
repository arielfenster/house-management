// GIFT-005: server/utils/spend-gift-card.ts (POST /api/gift-cards/:id/spend, DELETE /api/gift-cards/:id) with
// real JWT-scoped clients: error mapping, exact-zero delete, and attachment cleanup after a delete.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { deleteGiftCard, spendGiftCard } from '../../../server/utils/spend-gift-card'
import { adminClient, cleanup, createWorld, type World } from '../helpers'

const BUCKET = 'household-files'

let w: World

async function addCard(balance: number | null, options: { attachment?: boolean } = {}) {
  const id = randomUUID()
  const { error } = await w.a1.client.from('gift_cards').insert({ id, household_id: w.householdA, merchant: 'IKEA', access_type: 'barcode', current_balance: balance })
  if (error) {
    throw new Error(`insert failed: ${error.message}`)
  }
  let path: string | null = null
  if (options.attachment) {
    path = `${w.householdA}/${id}/${randomUUID()}.png`
    const uploaded = await w.a1.client.storage.from(BUCKET).upload(path, new Blob([new Uint8Array(8)], { type: 'image/png' }), { contentType: 'image/png' })
    if (uploaded.error) {
      throw new Error(`upload failed: ${uploaded.error.message}`)
    }
    await w.a1.client.from('gift_cards').update({ attachment_path: path, attachment_name: 'voucher.png', attachment_mime: 'image/png', attachment_size: 8 }).eq('id', id)
  }
  return {
    id,
    path,
  }
}

async function objectExists(path: string): Promise<boolean> {
  const folder = path.slice(0, path.lastIndexOf('/'))
  const { data } = await adminClient().storage.from(BUCKET).list(folder)
  return (data ?? []).some(o => `${folder}/${o.name}` === path)
}

beforeAll(async () => {
  w = await createWorld()
})
afterAll(cleanup)

describe('spendGiftCard', () => {
  it('subtracts and reports the remaining balance', async () => {
    const { id } = await addCard(120)
    expect(await spendGiftCard(w.a2.client, id, 7550)).toEqual({ ok: true, remaining: 44.5, deleted: false })
  })

  it('maps RPC errors to status codes', async () => {
    const { id } = await addCard(10)
    const unknown = await addCard(null)
    expect(await spendGiftCard(w.a1.client, id, 1001)).toMatchObject({ ok: false, status: 409, code: 'insufficient_balance' })
    expect(await spendGiftCard(w.a1.client, unknown.id, 100)).toMatchObject({ ok: false, status: 409, code: 'balance_unknown' })
    expect(await spendGiftCard(w.b1.client, id, 100)).toMatchObject({ ok: false, status: 404, code: 'gift_card_not_found' })
    expect(await spendGiftCard(w.a1.client, id, 0)).toMatchObject({ ok: false, status: 400, code: 'invalid_amount' })
  })

  it('spending the exact balance deletes the card and its attachment', async () => {
    const { id, path } = await addCard(25, { attachment: true })
    expect(await objectExists(path!)).toBe(true)
    expect(await spendGiftCard(w.a2.client, id, 2500)).toEqual({ ok: true, remaining: 0, deleted: true })
    expect((await adminClient().from('gift_cards').select('id').eq('id', id)).data).toEqual([])
    expect(await objectExists(path!)).toBe(false)
  })
})

describe('deleteGiftCard', () => {
  it('deletes the row and its attachment, as any member', async () => {
    const { id, path } = await addCard(50, { attachment: true })
    expect(await deleteGiftCard(w.a2.client, id)).toEqual({ ok: true })
    expect((await adminClient().from('gift_cards').select('id').eq('id', id)).data).toEqual([])
    expect(await objectExists(path!)).toBe(false)
  })

  it('B1 gets 404 and nothing is deleted; a second delete is 404', async () => {
    const { id, path } = await addCard(50, { attachment: true })
    expect(await deleteGiftCard(w.b1.client, id)).toMatchObject({ ok: false, status: 404 })
    expect(await objectExists(path!)).toBe(true)
    await deleteGiftCard(w.a1.client, id)
    expect(await deleteGiftCard(w.a1.client, id)).toMatchObject({ ok: false, status: 404, code: 'gift_card_not_found' })
  })
})
