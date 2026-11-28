// GIFT-004: server/utils/gift-card-secrets.ts — AES-256-GCM round trip, tamper/AAD/key checks, and the
// read/write logic behind GET/PUT /api/gift-cards/:id/secrets with real JWT-scoped clients (RLS decides).
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  decryptSecret,
  encryptSecret,
  parseSecretKey,
  readGiftCardSecrets,
  writeGiftCardSecrets,
} from '../../../server/utils/gift-card-secrets'
import { adminClient, cleanup, createWorld, type World } from '../helpers'

const key = randomBytes(32)
const otherKey = randomBytes(32)

let w: World

async function addCard(): Promise<string> {
  const id = randomUUID()
  const { error } = await w.a1.client.from('gift_cards').insert({ id, household_id: w.householdA, merchant: 'Shufersal', access_type: 'code' })
  if (error) {
    throw new Error(`insert failed: ${error.message}`)
  }
  return id
}

beforeAll(async () => {
  w = await createWorld()
})
afterAll(cleanup)

describe('encryption', () => {
  it('parses only a 32-byte base64 key', () => {
    expect(parseSecretKey(key.toString('base64'))?.equals(key)).toBe(true)
    expect(parseSecretKey(undefined)).toBeNull()
    expect(parseSecretKey('')).toBeNull()
    expect(parseSecretKey(randomBytes(16).toString('base64'))).toBeNull()
  })

  it('round-trips, with a fresh IV each time', () => {
    const id = randomUUID()
    const a = encryptSecret(key, id, '1234-5678 קוד')
    const b = encryptSecret(key, id, '1234-5678 קוד')
    expect(a).toMatch(/^v1:[\w-]+:[\w-]+:[\w-]+$/)
    expect(a).not.toBe(b)
    expect(a).not.toContain('1234')
    expect(decryptSecret(key, id, a)).toBe('1234-5678 קוד')
  })

  it('fails for another card (AAD), another key, tampering and bad formats', () => {
    const id = randomUUID()
    const value = encryptSecret(key, id, 'SECRET')
    expect(() => decryptSecret(key, randomUUID(), value)).toThrow()
    expect(() => decryptSecret(otherKey, id, value)).toThrow()
    const [v1, iv, tag, data] = value.split(':')
    const flipped = Buffer.from(data!, 'base64url')
    flipped[0] = flipped[0]! ^ 1
    expect(() => decryptSecret(key, id, [v1, iv, tag, flipped.toString('base64url')].join(':'))).toThrow()
    expect(() => decryptSecret(key, id, `v2:${iv}:${tag}:${data}`)).toThrow()
    expect(() => decryptSecret(key, id, 'plaintext')).toThrow()
  })
})

describe('read / write as the user', () => {
  it('A1 writes, A2 reads the plaintext; the database holds only ciphertext', async () => {
    const id = await addCard()
    expect(await writeGiftCardSecrets(w.a1.client, key, id, { code: ' GC-1234-5678 ', pin: '4321' })).toEqual({ ok: true, value: null })
    expect(await readGiftCardSecrets(w.a2.client, key, id)).toEqual({ ok: true, value: { code: 'GC-1234-5678', pin: '4321' } })
    const { data } = await adminClient().from('gift_cards').select('code_secret, pin_secret').eq('id', id).single()
    expect(data?.code_secret).toMatch(/^v1:/)
    expect(data?.code_secret).not.toContain('1234')
    expect(data?.pin_secret).not.toContain('4321')
  })

  it('omitted fields stay, empty or null clears', async () => {
    const id = await addCard()
    await writeGiftCardSecrets(w.a1.client, key, id, { code: 'ABC', pin: '1' })
    await writeGiftCardSecrets(w.a1.client, key, id, { pin: '' })
    expect(await readGiftCardSecrets(w.a1.client, key, id)).toEqual({ ok: true, value: { code: 'ABC', pin: null } })
    await writeGiftCardSecrets(w.a1.client, key, id, { code: null })
    expect(await readGiftCardSecrets(w.a1.client, key, id)).toEqual({ ok: true, value: { code: null, pin: null } })
  })

  it('B1 gets 404 for read and write; nothing changes', async () => {
    const id = await addCard()
    await writeGiftCardSecrets(w.a1.client, key, id, { code: 'MINE' })
    expect(await readGiftCardSecrets(w.b1.client, key, id)).toMatchObject({ ok: false, status: 404, code: 'gift_card_not_found' })
    expect(await writeGiftCardSecrets(w.b1.client, key, id, { code: 'HIJACK' })).toMatchObject({ ok: false, status: 404 })
    expect(await writeGiftCardSecrets(w.b1.client, key, id, {})).toMatchObject({ ok: false, status: 404 })
    expect(await readGiftCardSecrets(w.a1.client, key, id)).toEqual({ ok: true, value: { code: 'MINE', pin: null } })
  })

  it('rejects bad bodies and reports a missing or wrong key', async () => {
    const id = await addCard()
    expect(await writeGiftCardSecrets(w.a1.client, key, id, { code: 'x'.repeat(201) })).toMatchObject({ ok: false, status: 400 })
    expect(await writeGiftCardSecrets(w.a1.client, key, id, { cvv: '123' })).toMatchObject({ ok: false, status: 400 })
    expect(await writeGiftCardSecrets(w.a1.client, null, id, { code: 'x' })).toMatchObject({ ok: false, status: 500, code: 'secrets_unavailable' })
    await writeGiftCardSecrets(w.a1.client, key, id, { code: 'x' })
    expect(await readGiftCardSecrets(w.a1.client, otherKey, id)).toMatchObject({ ok: false, status: 500, code: 'secrets_unavailable' })
    expect(await readGiftCardSecrets(w.a1.client, null, id)).toMatchObject({ ok: false, status: 500 })
  })
})
