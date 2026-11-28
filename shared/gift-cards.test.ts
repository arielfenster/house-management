import * as v from 'valibot'
import { describe, expect, it } from 'vitest'
import {
  EMPTY_GIFT_CARD_FILTERS,
  activeFacetCount,
  countByStatusTab,
  attachmentPathFor,
  checkAttachment,
  currenciesInUse,
  expiryLabel,
  filterGiftCards,
  formatBalance,
  formatMoney,
  giftCardFields,
  hasActiveFilters,
  isExpiringSoon,
  listStateFromQuery,
  listStateToQuery,
  minorToDecimal,
  parseMoney,
  sortGiftCards,
  summarizeGiftCards,
  toMinor,
  type ListableGiftCard,
} from './gift-cards'
import {
  giftCardFormSchema,
  giftCardFormToColumns,
  giftCardSecretsBodySchema,
  secretsForType,
  spendBodySchema,
} from './validation/gift-cards'

const TODAY = '2026-11-28'

function card(fields: Partial<ListableGiftCard> = {}): ListableGiftCard {
  return {
    merchant: 'Shufersal',
    name: null,
    instructions: null,
    accessType: 'code',
    currentBalance: 100,
    currency: 'ILS',
    expiresOn: null,
    ...fields,
  }
}

describe('money', () => {
  it('parses plain amounts with . or , and at most 2 decimals', () => {
    expect(parseMoney('75')).toBe(7500)
    expect(parseMoney(' 75.5 ')).toBe(7550)
    expect(parseMoney('75,05')).toBe(7505)
    expect(parseMoney('0')).toBe(0)
    expect(parseMoney('9999999999.99')).toBe(999_999_999_999)
  })

  it('rejects anything else', () => {
    for (const input of ['', '-5', '1.234', '1,000.00', '1e3', 'abc', '12.', '.5', '10000000000']) {
      expect(parseMoney(input)).toBeNull()
    }
  })

  it('converts between numeric values and minor units without float drift', () => {
    expect(toMinor(69.9)).toBe(6990)
    expect(toMinor(0.1 + 0.2)).toBe(30)
    expect(minorToDecimal(6990)).toBe('69.90')
    expect(minorToDecimal(5)).toBe('0.05')
    expect(minorToDecimal(-120)).toBe('-1.20')
  })

  it('formats per currency, or Unknown', () => {
    expect(formatMoney(124000, 'ILS')).toBe('₪1,240.00')
    expect(formatMoney(5000, 'USD')).toBe('$50.00')
    expect(formatBalance(null, 'ILS')).toBe('Unknown')
    expect(formatBalance(69.9, 'EUR')).toBe('€69.90')
  })
})

describe('expiry', () => {
  it('labels expired, today, soon and later dates', () => {
    expect(expiryLabel(null, TODAY)).toBeNull()
    expect(expiryLabel('2026-11-27', TODAY)).toMatchObject({ text: 'Expired', tone: 'expired' })
    expect(expiryLabel(TODAY, TODAY)).toMatchObject({ text: 'Expires today', tone: 'soon' })
    expect(expiryLabel('2026-11-29', TODAY)).toMatchObject({ text: '1 day left', tone: 'soon' })
    expect(expiryLabel('2026-12-28', TODAY)).toMatchObject({ text: '30 days left', tone: 'soon' })
    expect(expiryLabel('2026-12-29', TODAY)).toMatchObject({ text: 'Exp Dec 29', tone: 'later' })
    expect(expiryLabel('2027-03-01', TODAY)?.text).toBe('Exp Mar 1, 2027')
  })

  it('expiring soon = today … 30 days, not expired', () => {
    expect(isExpiringSoon('2026-11-27', TODAY)).toBe(false)
    expect(isExpiringSoon(TODAY, TODAY)).toBe(true)
    expect(isExpiringSoon('2026-12-28', TODAY)).toBe(true)
    expect(isExpiringSoon('2026-12-29', TODAY)).toBe(false)
  })
})

describe('summary', () => {
  it('counts cards, totals known balances per currency, counts expiring soon', () => {
    const summary = summarizeGiftCards([
      card({ currentBalance: 0.1 }),
      card({ currentBalance: 0.2 }),
      card({ currentBalance: null }),
      card({ currency: 'USD', currentBalance: 50, expiresOn: '2026-12-01' }),
      card({ currency: 'EUR', currentBalance: 10, expiresOn: '2026-11-01' }),
    ], TODAY)
    expect(summary).toEqual({
      count: 5,
      totals: [
        { currency: 'ILS', minor: 30 },
        { currency: 'USD', minor: 5000 },
        { currency: 'EUR', minor: 1000 },
      ],
      expiringSoon: 1,
    })
  })

  it('lists currencies in use in the fixed order', () => {
    expect(currenciesInUse([card({ currency: 'GBP' }), card(), card({ currency: 'USD' }), card()])).toEqual(['ILS', 'USD', 'GBP'])
  })
})

describe('filter and sort', () => {
  const cards = [
    card({ merchant: 'IKEA', accessType: 'barcode', expiresOn: '2026-12-10' }),
    card({ merchant: 'שופרסל', name: 'Birthday', accessType: 'code', currentBalance: null }),
    card({ merchant: 'Amazon', accessType: 'account', currency: 'USD', instructions: 'Redeem at amazon.com/gc' }),
    card({ merchant: 'Max', accessType: 'prepaid', expiresOn: '2026-10-01' }),
  ]

  it('searches merchant, custom name and instructions, every word', () => {
    const search = (query: string) => filterGiftCards(cards, { ...EMPTY_GIFT_CARD_FILTERS, query }, TODAY).map(c => c.merchant)
    expect(search('ikea')).toEqual(['IKEA'])
    expect(search('שופר')).toEqual(['שופרסל'])
    expect(search('birthday')).toEqual(['שופרסל'])
    expect(search('amazon.com redeem')).toEqual(['Amazon'])
    expect(search('ikea birthday')).toEqual([])
  })

  it('combines type, currency and the status tab with the search', () => {
    const run = (filters: Partial<typeof EMPTY_GIFT_CARD_FILTERS>) =>
      filterGiftCards(cards, { ...EMPTY_GIFT_CARD_FILTERS, ...filters }, TODAY).map(c => c.merchant)
    expect(run({ type: 'barcode' })).toEqual(['IKEA'])
    expect(run({ status: 'expiring' })).toEqual(['IKEA'])
    expect(run({ status: 'expired' })).toEqual(['Max'])
    expect(run({ balance: 'unknown' })).toEqual(['שופרסל'])
    expect(run({ balance: 'known' })).toEqual(['IKEA', 'Amazon', 'Max'])
    expect(run({ currency: 'USD' })).toEqual(['Amazon'])
    expect(run({ type: 'code', status: 'expiring' })).toEqual([])
  })

  it('counts cards per status tab with search and facets applied', () => {
    expect(countByStatusTab(cards, EMPTY_GIFT_CARD_FILTERS, TODAY)).toEqual({ all: 4, expiring: 1, expired: 1 })
    expect(countByStatusTab(cards, { ...EMPTY_GIFT_CARD_FILTERS, currency: 'ILS', status: 'expired' }, TODAY)).toEqual({ all: 3, expiring: 1, expired: 1 })
    expect(countByStatusTab(cards, { ...EMPTY_GIFT_CARD_FILTERS, query: 'ikea' }, TODAY)).toEqual({ all: 1, expiring: 1, expired: 0 })
  })

  it('sorts by expiry (no expiry last, then merchant) or by merchant', () => {
    expect(sortGiftCards(cards, 'expiry').map(c => c.merchant)).toEqual(['Max', 'IKEA', 'Amazon', 'שופרסל'])
    expect(sortGiftCards(cards, 'merchant').map(c => c.merchant)).toEqual(['Amazon', 'IKEA', 'Max', 'שופרסל'])
  })

  it('knows when filters are active', () => {
    expect(hasActiveFilters(EMPTY_GIFT_CARD_FILTERS)).toBe(false)
    expect(hasActiveFilters({ ...EMPTY_GIFT_CARD_FILTERS, query: '  ' })).toBe(false)
    expect(hasActiveFilters({ ...EMPTY_GIFT_CARD_FILTERS, status: 'expired' })).toBe(true)
    expect(activeFacetCount({ ...EMPTY_GIFT_CARD_FILTERS, status: 'expired', query: 'x' })).toBe(0)
    expect(activeFacetCount({ ...EMPTY_GIFT_CARD_FILTERS, type: 'code', currency: 'USD', balance: 'unknown' })).toBe(3)
  })
})

describe('list state ↔ URL query', () => {
  it('round-trips and omits defaults', () => {
    const state = listStateFromQuery({ q: 'ikea', type: 'barcode', status: 'expiring', currency: 'usd', balance: 'known', sort: 'merchant' })
    expect(state).toEqual({
      filters: { query: 'ikea', type: 'barcode', currency: 'USD', balance: 'known', status: 'expiring' },
      sort: 'merchant',
    })
    expect(listStateToQuery(state)).toEqual({ q: 'ikea', type: 'barcode', currency: 'USD', balance: 'known', status: 'expiring', sort: 'merchant' })
    expect(listStateToQuery(listStateFromQuery({}))).toEqual({})
  })

  it('ignores unknown values', () => {
    expect(listStateFromQuery({ type: 'coupon', status: 'unknown', currency: 'dollars', balance: 'zero', sort: 'x', q: ['a', 'b'] })).toEqual({
      filters: { query: 'a', type: null, currency: null, balance: null, status: 'all' },
      sort: 'expiry',
    })
  })
})

describe('form fields and validation', () => {
  it('shows code/PIN only for types that use them', () => {
    expect(giftCardFields('account')).toMatchObject({ code: false, pin: false })
    expect(giftCardFields('prepaid')).toMatchObject({ code: true, codeLabel: 'Card number', hint: 'Don\'t store the CVV.' })
    expect(giftCardFields('barcode')).toMatchObject({ attachmentFirst: true })
  })

  it('normalizes the form', () => {
    const output = v.parse(giftCardFormSchema, {
      merchant: '  IKEA ',
      name: '',
      accessType: 'barcode',
      balance: '350,5',
      currency: 'ILS',
      expiresOn: '2026-12-20',
      websiteUrl: '',
      instructions: '  ',
    })
    expect(giftCardFormToColumns(output)).toEqual({
      merchant: 'IKEA',
      name: null,
      access_type: 'barcode',
      current_balance: 350.5,
      currency: 'ILS',
      expires_on: '2026-12-20',
      website_url: null,
      instructions: null,
    })
  })

  it('rejects bad values', () => {
    const base = { merchant: 'IKEA', name: '', accessType: 'code', balance: '', currency: 'ILS', expiresOn: '', websiteUrl: '', instructions: '' }
    expect(v.safeParse(giftCardFormSchema, { ...base, merchant: ' ' }).success).toBe(false)
    expect(v.safeParse(giftCardFormSchema, { ...base, balance: '1.234' }).success).toBe(false)
    expect(v.safeParse(giftCardFormSchema, { ...base, currency: 'JPY' }).success).toBe(false)
    expect(v.safeParse(giftCardFormSchema, { ...base, websiteUrl: 'javascript:alert(1)' }).success).toBe(false)
    expect(v.safeParse(giftCardFormSchema, { ...base, expiresOn: '2026-02-30' }).success).toBe(false)
    expect(v.parse(giftCardFormSchema, { ...base, balance: '' }).balance).toBeNull()
    expect(v.parse(giftCardFormSchema, { ...base, balance: '0' }).balance).toBe(0)
  })

  it('clears secrets the type hides and keeps omitted ones unchanged', () => {
    expect(secretsForType('account', { code: 'ABC', pin: '1234' })).toEqual({ code: null, pin: null })
    expect(secretsForType('code', { code: 'ABC' })).toEqual({ code: 'ABC' })
    expect(secretsForType('code', {})).toEqual({})
    expect(v.safeParse(giftCardSecretsBodySchema, { code: 'x', cvv: '123' }).success).toBe(false)
  })

  it('accepts only positive spend amounts with at most 2 decimals', () => {
    expect(v.parse(spendBodySchema, { amount: '75.5' })).toEqual({ amount: 7550 })
    for (const amount of ['0', '-1', '1.234', 'abc', '']) {
      expect(v.safeParse(spendBodySchema, { amount }).success).toBe(false)
    }
  })
})

describe('attachments', () => {
  it('accepts images and PDF up to 15 MB', () => {
    expect(checkAttachment({ name: 'voucher.png', type: 'image/png', size: 1000 })).toEqual({ ok: true, mimeType: 'image/png' })
    expect(checkAttachment({ name: 'IMG_1.HEIC', type: '', size: 1000 })).toEqual({ ok: true, mimeType: 'image/heic' })
    expect(checkAttachment({ name: 'v.pdf', type: 'application/pdf', size: 1000 }).ok).toBe(true)
    expect(checkAttachment({ name: 'notes.txt', type: 'text/plain', size: 10 }).ok).toBe(false)
    expect(checkAttachment({ name: 'big.png', type: 'image/png', size: 16 * 1024 * 1024 }).ok).toBe(false)
  })

  it('builds the object path from household, card and a fresh object id', () => {
    expect(attachmentPathFor('h', 'c', 'o', 'image/jpeg')).toBe('h/c/o.jpg')
    expect(attachmentPathFor('h', 'c', 'o', 'application/pdf')).toBe('h/c/o.pdf')
  })
})
