/**
 * Gift card rules shared by the client, the server routes and tests (features/GIFT-CARDS.md, D28, D29).
 * Money is handled in integer minor units (agorot/cents) on the client so no float arithmetic touches balances;
 * the database stores numeric(12,2) and does the subtraction (spend_gift_card).
 * Dates are household-local `YYYY-MM-DD` strings; `today` comes from `localToday(household.timezone)`.
 */
import { daysBetween } from './recurrence'
import { FILE_MAX_BYTES, formatFileSize, resolveMimeType } from './files'

// ---------------------------------------------------------------------------
// Access types and the form fields they use (features/GIFT-CARDS.md §6)
// ---------------------------------------------------------------------------

export const GIFT_CARD_ACCESS_TYPES = ['code', 'barcode', 'account', 'prepaid', 'other'] as const
export type GiftCardAccessType = (typeof GIFT_CARD_ACCESS_TYPES)[number]

export const ACCESS_TYPE_LABELS: Record<GiftCardAccessType, string> = {
  code: 'Code / PIN',
  barcode: 'Barcode / QR',
  account: 'Account',
  prepaid: 'Prepaid card',
  other: 'Other',
}

/** One line per type, shown next to it in the form (features/GIFT-CARDS.md §6): what kind of card it is. */
export const ACCESS_TYPE_DESCRIPTIONS: Record<GiftCardAccessType, string> = {
  code: 'You type or read out a code (and maybe a PIN) at checkout or online.',
  barcode: 'The cashier scans a barcode or QR code from your phone screen.',
  account: 'Already added to a store account or app; you use it by logging in there.',
  prepaid: 'A Visa / Mastercard-style card you pay with like a credit card.',
  other: 'Anything else, e.g. a paper voucher or a coupon booklet.',
}

/** Short labels for filter chips. */
export const ACCESS_TYPE_CHIP_LABELS: Record<GiftCardAccessType, string> = {
  code: 'Code',
  barcode: 'Barcode',
  account: 'Account',
  prepaid: 'Prepaid',
  other: 'Other',
}

export function isAccessType(value: unknown): value is GiftCardAccessType {
  return typeof value === 'string' && (GIFT_CARD_ACCESS_TYPES as readonly string[]).includes(value)
}

export interface GiftCardFieldSet {
  /** Code field shown, and its label. */
  code: boolean
  codeLabel: string
  pin: boolean
  /** The attachment comes first in the form and in Show gift card (barcode cards). */
  attachmentFirst: boolean
  /** Helper text under the form, or null. */
  hint: string | null
}

export function giftCardFields(type: GiftCardAccessType): GiftCardFieldSet {
  switch (type) {
    case 'code':
      return {
        code: true,
        codeLabel: 'Code',
        pin: true,
        attachmentFirst: false,
        hint: null,
      }
    case 'barcode':
      return {
        code: true,
        codeLabel: 'Number under the barcode',
        pin: true,
        attachmentFirst: true,
        hint: 'Add a photo or screenshot of the barcode.',
      }
    case 'account':
      return {
        code: false,
        codeLabel: 'Code',
        pin: false,
        attachmentFirst: false,
        hint: 'Don\'t store your account password.',
      }
    case 'prepaid':
      return {
        code: true,
        codeLabel: 'Card number',
        pin: true,
        attachmentFirst: false,
        hint: 'Don\'t store the CVV.',
      }
    case 'other':
      return {
        code: true,
        codeLabel: 'Code',
        pin: true,
        attachmentFirst: false,
        hint: null,
      }
  }
}

// ---------------------------------------------------------------------------
// Limits (keep in sync with supabase/migrations/*_gift_cards.sql)
// ---------------------------------------------------------------------------

export const GIFT_CARD_MERCHANT_MAX = 100
export const GIFT_CARD_NAME_MAX = 100
export const GIFT_CARD_INSTRUCTIONS_MAX = 2000
export const GIFT_CARD_URL_MAX = 2000
export const GIFT_CARD_CODE_MAX = 200
export const GIFT_CARD_PIN_MAX = 50
/** numeric(12,2): 9,999,999,999.99 in minor units. */
export const GIFT_CARD_MAX_MINOR = 999_999_999_999

/** "Expiring soon" window in days (D29). */
export const EXPIRING_SOON_DAYS = 30

// ---------------------------------------------------------------------------
// Currencies (D29: fixed list; DB check is only `^[A-Z]{3}$`)
// ---------------------------------------------------------------------------

export const GIFT_CARD_CURRENCIES = ['ILS', 'USD', 'EUR', 'GBP'] as const
export type GiftCardCurrency = (typeof GIFT_CARD_CURRENCIES)[number]
export const DEFAULT_CURRENCY: GiftCardCurrency = 'ILS'

export function isCurrency(value: unknown): value is GiftCardCurrency {
  return typeof value === 'string' && (GIFT_CARD_CURRENCIES as readonly string[]).includes(value)
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

const MONEY_PATTERN = /^(\d{1,10})(?:[.,](\d{1,2}))?$/

/**
 * Parses a typed amount ("75", "75.5", "75,50", " 1200 ") to minor units; null when it is not a plain
 * non-negative amount with at most 2 decimals. No thousands separators.
 */
export function parseMoney(input: string): number | null {
  const match = MONEY_PATTERN.exec(input.trim())
  if (!match) {
    return null
  }
  const whole = Number(match[1])
  const fraction = Number((match[2] ?? '').padEnd(2, '0'))
  const minor = whole * 100 + fraction
  return minor <= GIFT_CARD_MAX_MINOR ? minor : null
}

/** A numeric(12,2) value from the database (a JS number like 69.9) → minor units. */
export function toMinor(amount: number): number {
  return Math.round(amount * 100)
}

/** Minor units → the decimal string sent to the server / RPC ("69.90"). */
export function minorToDecimal(minor: number): string {
  const sign = minor < 0 ? '-' : ''
  const abs = Math.abs(minor)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** "₪1,240.00", "$50.00". */
export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100)
}

/** Balance text for a row/sheet: formatted, or "Unknown". */
export function formatBalance(balance: number | null, currency: string): string {
  return balance === null ? 'Unknown' : formatMoney(toMinor(balance), currency)
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

export type ExpiryTone = 'expired' | 'soon' | 'later'

export interface ExpiryLabel {
  /** Short row text: "Expired", "Expires today", "5 days left", "Exp Dec 14". */
  text: string
  /** Long form for screen readers and the detail sheet. */
  description: string
  tone: ExpiryTone
}

function formatDate(date: string, today: string, style: 'short' | 'long'): string {
  const [y, m, d] = date.split('-').map(Number)
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    year: sameYear && style === 'short' ? undefined : 'numeric',
  }).format(new Date(Date.UTC(y!, m! - 1, d!)))
}

export function expiryLabel(expiresOn: string | null, today: string): ExpiryLabel | null {
  if (!expiresOn) {
    return null
  }
  const days = daysBetween(today, expiresOn)
  const long = formatDate(expiresOn, today, 'long')
  if (days < 0) {
    return {
      text: 'Expired',
      description: `Expired on ${long}`,
      tone: 'expired',
    }
  }
  if (days === 0) {
    return {
      text: 'Expires today',
      description: `Expires today, ${long}`,
      tone: 'soon',
    }
  }
  if (days <= EXPIRING_SOON_DAYS) {
    return {
      text: days === 1 ? '1 day left' : `${days} days left`,
      description: `Expires in ${days === 1 ? '1 day' : `${days} days`}, ${long}`,
      tone: 'soon',
    }
  }
  return {
    text: `Exp ${formatDate(expiresOn, today, 'short')}`,
    description: `Expires ${long}`,
    tone: 'later',
  }
}

export function isExpired(expiresOn: string | null, today: string): boolean {
  return expiresOn !== null && expiresOn < today
}

/** Not expired, and expires within EXPIRING_SOON_DAYS (today included). */
export function isExpiringSoon(expiresOn: string | null, today: string): boolean {
  return expiresOn !== null && expiresOn >= today && daysBetween(today, expiresOn) <= EXPIRING_SOON_DAYS
}

// ---------------------------------------------------------------------------
// List: summary, search, filters, sort (features/GIFT-CARDS.md §5–6)
// ---------------------------------------------------------------------------

/** What the list logic needs from a card. */
export interface ListableGiftCard {
  merchant: string
  name: string | null
  instructions: string | null
  accessType: GiftCardAccessType
  currentBalance: number | null
  currency: string
  expiresOn: string | null
}

export interface CurrencyTotal {
  currency: string
  minor: number
}

export interface GiftCardSummary {
  count: number
  /** Known balances only, one entry per currency in use (never added across currencies). */
  totals: CurrencyTotal[]
  expiringSoon: number
}

function currencyOrder(currency: string): number {
  const index = (GIFT_CARD_CURRENCIES as readonly string[]).indexOf(currency)
  return index === -1 ? GIFT_CARD_CURRENCIES.length : index
}

export function summarizeGiftCards(cards: readonly ListableGiftCard[], today: string): GiftCardSummary {
  const totals = new Map<string, number>()
  let expiringSoon = 0
  for (const card of cards) {
    if (card.currentBalance !== null) {
      totals.set(card.currency, (totals.get(card.currency) ?? 0) + toMinor(card.currentBalance))
    }
    if (isExpiringSoon(card.expiresOn, today)) {
      expiringSoon++
    }
  }
  return {
    count: cards.length,
    totals: [...totals]
      .map(([currency, minor]) => ({
        currency,
        minor,
      }))
      .sort((a, b) => currencyOrder(a.currency) - currencyOrder(b.currency) || a.currency.localeCompare(b.currency)),
    expiringSoon,
  }
}

/** Currencies used by these cards, in list order (for the currency chips, shown when more than one). */
export function currenciesInUse(cards: readonly ListableGiftCard[]): string[] {
  return [...new Set(cards.map(card => card.currency))]
    .sort((a, b) => currencyOrder(a) - currencyOrder(b) || a.localeCompare(b))
}

/** Status tabs above the list (one at a time, like the task list's status tabs). */
export const GIFT_CARD_STATUS_TABS = ['all', 'expiring', 'expired'] as const
export type GiftCardStatusTab = (typeof GIFT_CARD_STATUS_TABS)[number]

export const STATUS_TAB_LABELS: Record<GiftCardStatusTab, string> = {
  all: 'All',
  expiring: 'Expiring soon',
  expired: 'Expired',
}

/** Long form for screen readers and the summary link. */
export const STATUS_TAB_DESCRIPTIONS: Record<GiftCardStatusTab, string> = {
  all: 'All cards',
  expiring: `Expiring within ${EXPIRING_SOON_DAYS} days`,
  expired: 'Expired',
}

/** Balance facet in the Filters sheet. */
export const GIFT_CARD_BALANCE_FILTERS = ['known', 'unknown'] as const
export type GiftCardBalanceFilter = (typeof GIFT_CARD_BALANCE_FILTERS)[number]

export const BALANCE_FILTER_LABELS: Record<GiftCardBalanceFilter, string> = {
  known: 'Known balance',
  unknown: 'Unknown balance',
}

export const GIFT_CARD_SORTS = ['expiry', 'merchant'] as const
export type GiftCardSort = (typeof GIFT_CARD_SORTS)[number]

export const SORT_LABELS: Record<GiftCardSort, string> = {
  expiry: 'Expiry date',
  merchant: 'Merchant A–Z',
}

export interface GiftCardFilters {
  /** Free text over merchant, custom name and instructions. */
  query: string
  type: GiftCardAccessType | null
  currency: string | null
  balance: GiftCardBalanceFilter | null
  status: GiftCardStatusTab
}

export const EMPTY_GIFT_CARD_FILTERS: GiftCardFilters = {
  query: '',
  type: null,
  currency: null,
  balance: null,
  status: 'all',
}

/** Facets set in the Filters sheet (type, currency, balance): the Filters button badge. Search and the tab are separate. */
export function activeFacetCount(filters: GiftCardFilters): number {
  return [filters.type, filters.currency, filters.balance].filter(value => value !== null).length
}

/** Anything narrowing the list: search, facets or a status tab other than All. */
export function hasActiveFilters(filters: GiftCardFilters): boolean {
  return filters.query.trim() !== '' || activeFacetCount(filters) > 0 || filters.status !== 'all'
}

export function matchesStatusTab(card: ListableGiftCard, status: GiftCardStatusTab, today: string): boolean {
  switch (status) {
    case 'all':
      return true
    case 'expiring':
      return isExpiringSoon(card.expiresOn, today)
    case 'expired':
      return isExpired(card.expiresOn, today)
  }
}

/** Case-insensitive; every word must appear in the merchant, custom name or instructions (Hebrew as-is). */
export function matchesGiftCardQuery(card: ListableGiftCard, query: string): boolean {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) {
    return true
  }
  const haystack = `${card.merchant}\n${card.name ?? ''}\n${card.instructions ?? ''}`.toLocaleLowerCase()
  return words.every(word => haystack.includes(word))
}

/** Search and type/currency facets, without the status tab (used for the tab counts). */
function matchesSearchAndFacets(card: ListableGiftCard, filters: GiftCardFilters): boolean {
  return (filters.type === null || card.accessType === filters.type)
    && (filters.currency === null || card.currency === filters.currency)
    && (filters.balance === null || (filters.balance === 'unknown') === (card.currentBalance === null))
    && matchesGiftCardQuery(card, filters.query)
}

/** Search, facets and the status tab combine (AND). */
export function filterGiftCards<T extends ListableGiftCard>(cards: readonly T[], filters: GiftCardFilters, today: string): T[] {
  return cards.filter(card => matchesSearchAndFacets(card, filters) && matchesStatusTab(card, filters.status, today))
}

/** Cards per status tab, with search and facets applied (the numbers on the tabs). */
export function countByStatusTab(cards: readonly ListableGiftCard[], filters: GiftCardFilters, today: string): Record<GiftCardStatusTab, number> {
  const counts: Record<GiftCardStatusTab, number> = {
    all: 0,
    expiring: 0,
    expired: 0,
  }
  for (const card of cards) {
    if (!matchesSearchAndFacets(card, filters)) {
      continue
    }
    for (const tab of GIFT_CARD_STATUS_TABS) {
      if (matchesStatusTab(card, tab, today)) {
        counts[tab]++
      }
    }
  }
  return counts
}

function compareMerchant(a: ListableGiftCard, b: ListableGiftCard): number {
  return a.merchant.localeCompare(b.merchant, undefined, { sensitivity: 'base' })
    || (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' })
}

/** expiry: soonest first (expired first), no expiry last, then merchant. merchant: A–Z, locale-aware. */
export function sortGiftCards<T extends ListableGiftCard>(cards: readonly T[], sort: GiftCardSort): T[] {
  return [...cards].sort((a, b) => {
    if (sort === 'expiry') {
      if (a.expiresOn !== b.expiresOn) {
        if (a.expiresOn === null) {
          return 1
        }
        if (b.expiresOn === null) {
          return -1
        }
        return a.expiresOn < b.expiresOn ? -1 : 1
      }
    }
    return compareMerchant(a, b)
  })
}

// ---------------------------------------------------------------------------
// Filters ↔ URL query (`?q=ikea&type=barcode&status=expiring,unknown&currency=USD&sort=merchant`)
// ---------------------------------------------------------------------------

export interface GiftCardListState {
  filters: GiftCardFilters
  sort: GiftCardSort
}

function firstString(value: unknown): string {
  if (Array.isArray(value)) {
    return firstString(value[0])
  }
  return typeof value === 'string' ? value : ''
}

/** Reads list state from a route query; unknown values are ignored. */
export function listStateFromQuery(query: Record<string, unknown>): GiftCardListState {
  const type = firstString(query.type)
  const currency = firstString(query.currency).toUpperCase()
  const sort = firstString(query.sort)
  const status = firstString(query.status)
  const balance = firstString(query.balance)
  return {
    filters: {
      query: firstString(query.q).slice(0, 200),
      type: isAccessType(type) ? type : null,
      currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
      balance: (GIFT_CARD_BALANCE_FILTERS as readonly string[]).includes(balance) ? balance as GiftCardBalanceFilter : null,
      status: (GIFT_CARD_STATUS_TABS as readonly string[]).includes(status) ? status as GiftCardStatusTab : 'all',
    },
    sort: sort === 'merchant' ? 'merchant' : 'expiry',
  }
}

/** List state → query values; defaults are omitted so a plain page has a clean URL. */
export function listStateToQuery(state: GiftCardListState): Record<string, string> {
  const query: Record<string, string> = {}
  const text = state.filters.query.trim()
  if (text) {
    query.q = text
  }
  if (state.filters.type) {
    query.type = state.filters.type
  }
  if (state.filters.currency) {
    query.currency = state.filters.currency
  }
  if (state.filters.balance) {
    query.balance = state.filters.balance
  }
  if (state.filters.status !== 'all') {
    query.status = state.filters.status
  }
  if (state.sort !== 'expiry') {
    query.sort = state.sort
  }
  return query
}

// ---------------------------------------------------------------------------
// Attachments (images + PDF in the household-files bucket, D26)
// ---------------------------------------------------------------------------

export const GIFT_CARD_ATTACHMENT_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/gif',
  'application/pdf',
]

const ATTACHMENT_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
}

export const GIFT_CARD_ATTACHMENT_ACCEPT = 'image/*,.heic,.heif,application/pdf,.pdf'

export const GIFT_CARD_ATTACHMENT_MAX_BYTES = FILE_MAX_BYTES

/** Object path: `{household}/{card id}/{uuid}.{ext}` (a fresh name per upload, so a replace never overwrites). */
export function attachmentPathFor(householdId: string, cardId: string, objectId: string, mimeType: string): string {
  return `${householdId}/${cardId}/${objectId}.${ATTACHMENT_EXTENSIONS[mimeType] ?? 'bin'}`
}

export type AttachmentCheck =
  | { ok: true, mimeType: string }
  | { ok: false, error: string }

/** Client pre-check before upload: images or PDF, at most 15 MB (the bucket enforces the size limit too). */
export function checkAttachment(file: { name: string, type: string, size: number }): AttachmentCheck {
  const mimeType = resolveMimeType(file.name, file.type)
  if (!mimeType || !GIFT_CARD_ATTACHMENT_MIME_TYPES.includes(mimeType)) {
    return {
      ok: false,
      error: 'Use an image (photo or screenshot) or a PDF.',
    }
  }
  if (file.size > GIFT_CARD_ATTACHMENT_MAX_BYTES) {
    return {
      ok: false,
      error: `This file is larger than ${formatFileSize(GIFT_CARD_ATTACHMENT_MAX_BYTES)}.`,
    }
  }
  return {
    ok: true,
    mimeType,
  }
}
