import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import * as v from 'valibot'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import {
  giftCardSecretsBodySchema,
  type GiftCardError,
  type GiftCardSecrets,
  type GiftCardSecretsBody,
} from '../../shared/validation/gift-cards'

/**
 * Gift-card code and PIN encryption (D27, docs/04-AUTHORIZATION.md "Gift cards").
 * AES-256-GCM with a server-only key (`NUXT_GIFT_CARD_SECRET_KEY`, 32 random bytes, base64). The card id is the
 * additional authenticated data, so ciphertext copied onto another card does not decrypt. Stored format:
 * `v1:<iv>:<tag>:<data>`, each part base64url (the gift_cards check accepts only this shape).
 * Reads and writes go through the user's JWT client: RLS decides whether the card is visible (no service role).
 */

const VERSION = 'v1'
const IV_BYTES = 12

/** The 32-byte key from its base64 form, or null when missing or malformed. */
export function parseSecretKey(raw: string | undefined): Buffer | null {
  if (!raw) {
    return null
  }
  const key = Buffer.from(raw.trim(), 'base64')
  return key.length === 32 ? key : null
}

export function encryptSecret(key: Buffer, cardId: string, plaintext: string): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(cardId, 'utf8'))
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join(':')
}

/** Throws when the value is malformed, was made with another key, or belongs to another card. */
export function decryptSecret(key: Buffer, cardId: string, value: string): string {
  const [version, iv, tag, data, ...rest] = value.split(':')
  if (version !== VERSION || !iv || !tag || !data || rest.length) {
    throw new Error('unsupported_secret_format')
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
  decipher.setAAD(Buffer.from(cardId, 'utf8'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
}

export type SecretsResult<T>
  = | { ok: true, value: T }
    | { ok: false, status: 400 | 404 | 500, code: GiftCardError }

function failure(status: 400 | 404 | 500, code: GiftCardError): { ok: false, status: 400 | 404 | 500, code: GiftCardError } {
  return {
    ok: false,
    status,
    code,
  }
}

/** Decrypted code and PIN of a card the user can see (GET /api/gift-cards/:id/secrets). */
export async function readGiftCardSecrets(
  client: SupabaseClient<Database>,
  key: Buffer | null,
  id: string,
): Promise<SecretsResult<GiftCardSecrets>> {
  if (!key) {
    return failure(500, 'secrets_unavailable')
  }
  const { data, error } = await client.from('gift_cards').select('code_secret, pin_secret').eq('id', id).maybeSingle()
  if (error) {
    return failure(500, 'secrets_unavailable')
  }
  if (!data) {
    return failure(404, 'gift_card_not_found')
  }
  try {
    return {
      ok: true,
      value: {
        code: data.code_secret === null ? null : decryptSecret(key, id, data.code_secret),
        pin: data.pin_secret === null ? null : decryptSecret(key, id, data.pin_secret),
      },
    }
  } catch {
    return failure(500, 'secrets_unavailable')
  }
}

/**
 * Encrypts and stores the given fields (PUT /api/gift-cards/:id/secrets): omitted = unchanged, '' or null =
 * cleared. `raw` is the request body, validated here.
 */
export async function writeGiftCardSecrets(
  client: SupabaseClient<Database>,
  key: Buffer | null,
  id: string,
  raw: unknown,
): Promise<SecretsResult<null>> {
  const parsed = v.safeParse(giftCardSecretsBodySchema, raw ?? {})
  if (!parsed.success) {
    return failure(400, 'save_failed')
  }
  if (!key) {
    return failure(500, 'secrets_unavailable')
  }
  const body: GiftCardSecretsBody = parsed.output
  const columns: { code_secret?: string | null, pin_secret?: string | null } = {}
  if (body.code !== undefined) {
    columns.code_secret = body.code ? encryptSecret(key, id, body.code) : null
  }
  if (body.pin !== undefined) {
    columns.pin_secret = body.pin ? encryptSecret(key, id, body.pin) : null
  }

  // Empty update: still confirm the card is visible, so the answer is the same as for a real write.
  const query = Object.keys(columns).length
    ? client.from('gift_cards').update(columns).eq('id', id).select('id')
    : client.from('gift_cards').select('id').eq('id', id)
  const { data, error } = await query
  if (error) {
    return failure(500, 'save_failed')
  }
  if (!data.length) {
    return failure(404, 'gift_card_not_found')
  }
  return {
    ok: true,
    value: null,
  }
}
