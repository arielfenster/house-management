import * as v from 'valibot'
import { isValidIsoDate } from '../recurrence'
import {
  GIFT_CARD_ACCESS_TYPES,
  GIFT_CARD_CODE_MAX,
  GIFT_CARD_CURRENCIES,
  GIFT_CARD_INSTRUCTIONS_MAX,
  GIFT_CARD_MERCHANT_MAX,
  GIFT_CARD_NAME_MAX,
  GIFT_CARD_PIN_MAX,
  GIFT_CARD_URL_MAX,
  giftCardFields,
  parseMoney,
  type GiftCardAccessType,
  type GiftCardCurrency,
} from '../gift-cards'

// Keep in sync with the gift_cards checks (supabase/migrations/*_gift_cards.sql) and features/GIFT-CARDS.md §9.

/** Optional text field: trimmed, '' → null. */
function optionalText(max: number) {
  return v.pipe(
    v.string(),
    v.trim(),
    v.maxLength(max, `Use at most ${max} characters.`),
    v.transform(text => text || null),
  )
}

/** Amount typed by the user → minor units; '' → null when allowed. Zero is allowed here (update to 0 = used up). */
const balanceSchema = v.pipe(
  v.string(),
  v.trim(),
  v.check(text => text === '' || parseMoney(text) !== null, 'Enter an amount like 120 or 49.90.'),
  v.transform(text => (text === '' ? null : parseMoney(text))),
)

export const websiteUrlSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(GIFT_CARD_URL_MAX, `Use at most ${GIFT_CARD_URL_MAX} characters.`),
  v.check(text => text === '' || /^https?:\/\/\S+$/i.test(text), 'Enter a link starting with https://'),
  v.transform(text => text || null),
)

/**
 * Create/edit form (GIFT-007). Values are what the inputs hold; the output is normalized. Code and PIN are
 * not columns: they go to PUT /api/gift-cards/:id/secrets (D27). The balance is in minor units (null = unknown).
 */
export const giftCardFormSchema = v.object({
  merchant: v.pipe(
    v.string(),
    v.trim(),
    v.nonEmpty('Enter the merchant.'),
    v.maxLength(GIFT_CARD_MERCHANT_MAX, `Use at most ${GIFT_CARD_MERCHANT_MAX} characters.`),
  ),
  name: optionalText(GIFT_CARD_NAME_MAX),
  accessType: v.picklist(GIFT_CARD_ACCESS_TYPES),
  balance: balanceSchema,
  currency: v.picklist(GIFT_CARD_CURRENCIES),
  expiresOn: v.pipe(
    v.string(),
    v.trim(),
    v.check(text => text === '' || isValidIsoDate(text), 'Enter a valid date.'),
    v.transform(text => text || null),
  ),
  websiteUrl: websiteUrlSchema,
  instructions: optionalText(GIFT_CARD_INSTRUCTIONS_MAX),
})

export interface GiftCardFormValues {
  merchant: string
  name: string
  accessType: GiftCardAccessType
  balance: string
  currency: GiftCardCurrency
  expiresOn: string
  websiteUrl: string
  instructions: string
}

export type GiftCardFormOutput = v.InferOutput<typeof giftCardFormSchema>

/** Columns written by the form (insert and update). current_balance is a decimal number (numeric(12,2)). */
export interface GiftCardFormColumns {
  merchant: string
  name: string | null
  access_type: GiftCardAccessType
  current_balance: number | null
  currency: GiftCardCurrency
  expires_on: string | null
  website_url: string | null
  instructions: string | null
}

/**
 * Form output → columns. A balance of 0 is not a column value (the card is used up and deleted instead, D29),
 * so callers check `form.balance === 0` first. Minor units → a decimal with at most 2 places, exact in JSON.
 */
export function giftCardFormToColumns(form: GiftCardFormOutput): GiftCardFormColumns {
  return {
    merchant: form.merchant,
    name: form.name,
    access_type: form.accessType,
    current_balance: form.balance === null || form.balance === 0 ? null : form.balance / 100,
    currency: form.currency,
    expires_on: form.expiresOn,
    website_url: form.websiteUrl,
    instructions: form.instructions,
  }
}

// ---------------------------------------------------------------------------
// Secrets (code, PIN): body of PUT /api/gift-cards/:id/secrets, response of GET (D27)
// ---------------------------------------------------------------------------

/** Each field: omitted = unchanged, '' or null = cleared, text = set. */
export const giftCardSecretsBodySchema = v.strictObject({
  code: v.optional(v.nullable(v.pipe(
    v.string(),
    v.trim(),
    v.maxLength(GIFT_CARD_CODE_MAX, `Use at most ${GIFT_CARD_CODE_MAX} characters.`),
  ))),
  pin: v.optional(v.nullable(v.pipe(
    v.string(),
    v.trim(),
    v.maxLength(GIFT_CARD_PIN_MAX, `Use at most ${GIFT_CARD_PIN_MAX} characters.`),
  ))),
})

export type GiftCardSecretsBody = v.InferInput<typeof giftCardSecretsBodySchema>

export interface GiftCardSecrets {
  code: string | null
  pin: string | null
}

/** Secrets the form sends for a type: fields the type hides are cleared (features/GIFT-CARDS.md §6). */
export function secretsForType(type: GiftCardAccessType, secrets: GiftCardSecretsBody): GiftCardSecretsBody {
  const fields = giftCardFields(type)
  const body: GiftCardSecretsBody = {}
  if ('code' in secrets || !fields.code) {
    body.code = fields.code ? secrets.code ?? null : null
  }
  if ('pin' in secrets || !fields.pin) {
    body.pin = fields.pin ? secrets.pin ?? null : null
  }
  return body
}

// ---------------------------------------------------------------------------
// Spend: body of POST /api/gift-cards/:id/spend
// ---------------------------------------------------------------------------

/** A positive decimal string with at most 2 decimals ("75", "75.50"); output is the amount in minor units. */
export const spendBodySchema = v.object({
  amount: v.pipe(
    v.string(),
    v.trim(),
    v.check(text => (parseMoney(text) ?? 0) > 0, 'Enter an amount like 75 or 49.90.'),
    v.transform(text => parseMoney(text)!),
  ),
})

export const giftCardIdSchema = v.pipe(v.string(), v.uuid('Invalid gift card id.'))

/** Stable error codes of the gift-card routes and the spend_gift_card RPC. */
export type GiftCardError
  = | 'not_authenticated'
    | 'gift_card_not_found'
    | 'invalid_amount'
    | 'balance_unknown'
    | 'insufficient_balance'
    | 'secrets_unavailable'
    | 'save_failed'
    | 'delete_failed'

/** Error code → toast message. */
export function giftCardErrorMessage(code: string | undefined): string {
  switch (code) {
    case 'gift_card_not_found':
      return 'This gift card no longer exists.'
    case 'not_authenticated':
      return 'Your session has expired. Please sign in again.'
    case 'invalid_amount':
      return 'Enter an amount like 75 or 49.90.'
    case 'balance_unknown':
      return 'Update the balance first.'
    case 'insufficient_balance':
      return 'That is more than the balance.'
    case 'secrets_unavailable':
      return 'The code can\'t be shown right now. Please try again later.'
    case 'delete_failed':
      return 'Could not delete the gift card. Please try again.'
    default:
      return 'Something went wrong. Please try again.'
  }
}
