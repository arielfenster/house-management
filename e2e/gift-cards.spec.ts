import { expect, test, type Page } from '@playwright/test'
import { ROUTES } from '../shared/routes'
import { adminClient } from '../supabase/tests/helpers'
import { signUpAndJoin, signUpWithHousehold, waitForHydration } from './support/session'
import { deleteUser, newUser } from './support/users'

// GIFT-010: gift cards end to end, on the phone and desktop projects: add a code card and a barcode card with an
// image, the list never receives codes, summary/search/filter, Show gift card, spend + undo, update balance,
// spend the rest (card used up and deleted), type-adaptive form, and the second member sees and shows a card.

const BUCKET = 'household-files'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

function isoInDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function householdOf(email: string): Promise<string | null> {
  const admin = adminClient()
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = data?.users.find(u => u.email === email)
  if (!user) {
    return null
  }
  const { data: membership } = await admin.from('household_members').select('household_id').eq('user_id', user.id).maybeSingle()
  return membership?.household_id ?? null
}

/** Removes the household's storage objects (deleting the household does not cascade to Storage). */
async function deleteObjectsOf(email: string) {
  const hid = await householdOf(email)
  if (!hid) {
    return
  }
  const admin = adminClient()
  const { data: folders } = await admin.storage.from(BUCKET).list(hid)
  for (const folder of folders ?? []) {
    const { data: objects } = await admin.storage.from(BUCKET).list(`${hid}/${folder.name}`)
    const paths = (objects ?? []).map(o => `${hid}/${folder.name}/${o.name}`)
    if (paths.length) {
      await admin.storage.from(BUCKET).remove(paths)
    }
  }
}

async function openGiftCards(page: Page) {
  await page.goto(ROUTES.giftCards)
  await waitForHydration(page)
  await expect(page.getByRole('heading', { name: 'Gift cards', level: 1 })).toBeVisible()
}

async function openAddSheet(page: Page) {
  await page.getByRole('button', { name: 'Add card' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add a gift card' })
  await expect(sheet).toBeVisible()
  return sheet
}

test('add, show, spend, update and use up gift cards; the other member sees them', { tag: '@critical' }, async ({ page, browser }, testInfo) => {
  const user = newUser(`gift-${testInfo.project.name}`)
  const partner = newUser(`gift2-${testInfo.project.name}`)
  const list = page.getByRole('list', { name: 'Gift cards' })
  const summary = page.getByTestId('gift-card-summary')
  const shufersalRow = list.getByRole('listitem').filter({ hasText: 'Shufersal' })
  const ikeaRow = list.getByRole('listitem').filter({ hasText: 'IKEA' })

  // Every gift_cards response the browser receives: the list must never carry code/PIN ciphertext or plaintext.
  const giftCardResponses: string[] = []
  page.on('response', async (response) => {
    if (response.url().includes('/rest/v1/gift_cards')) {
      giftCardResponses.push(await response.text().catch(() => ''))
    }
  })

  try {
    await signUpWithHousehold(page, user)
    await openGiftCards(page)
    await expect(page.getByText('No gift cards yet')).toBeVisible()

    // A code card: Hebrew name, decimal comma.
    let sheet = await openAddSheet(page)
    await sheet.getByLabel('Merchant').fill('Shufersal')
    await sheet.getByLabel('Name', { exact: true }).fill('יום הולדת')
    await sheet.getByLabel('Balance').fill('200')
    await sheet.getByLabel('Code', { exact: true }).fill('6001-2345-6789')
    await sheet.getByLabel('PIN', { exact: true }).fill('4821')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toBeHidden()
    await expect(shufersalRow).toContainText('₪200.00')

    // The form adapts: account cards have no code/PIN.
    sheet = await openAddSheet(page)
    await sheet.getByRole('radio', { name: /^Account/ }).check()
    await expect(sheet.getByText('Already added to a store account or app')).toBeVisible()
    await expect(sheet.getByLabel('Code', { exact: true })).toHaveCount(0)
    await expect(sheet.getByText('Don\'t store your account password.')).toBeVisible()
    // A barcode card with an image, expiring soon.
    await sheet.getByRole('radio', { name: /^Barcode \/ QR/ }).check()
    await expect(sheet.getByText('Barcode image')).toBeVisible()
    await sheet.getByLabel('Merchant').fill('IKEA')
    await sheet.locator('input[type=file]:not([capture])').setInputFiles({ name: 'ikea voucher.png', mimeType: 'image/png', buffer: PNG })
    await expect(sheet.getByText('ikea voucher.png')).toBeVisible()
    await sheet.getByLabel('Balance').fill('350,5')
    await sheet.getByLabel('Expires', { exact: true }).fill(isoInDays(10))
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toBeHidden()
    await expect(ikeaRow).toContainText('₪350.50')
    await expect(ikeaRow).toContainText('days left')

    // Summary per currency; search narrows it; filters live in the URL.
    await expect(summary).toContainText('2 cards')
    await expect(summary).toContainText('₪550.50')
    await expect(summary).toContainText('1 expiring soon')
    // Search: the term shows as a removable chip.
    await page.getByRole('searchbox', { name: 'Search gift cards' }).fill('ikea')
    await expect(summary).toContainText('1 of 2 cards')
    await expect(summary).toContainText('₪350.50')
    await expect(page).toHaveURL(/q=ikea/)
    await page.getByRole('button', { name: 'Remove search: “ikea”' }).click()
    await expect(list.getByRole('listitem')).toHaveCount(2)

    // Status tabs with counts (like the task list).
    await expect(page.getByRole('button', { name: 'Expiring within 30 days, 1' })).toBeVisible()
    await page.getByRole('button', { name: 'Expiring within 30 days, 1' }).click()
    await expect(list.getByRole('listitem')).toHaveCount(1)
    // The tab is written to the URL asynchronously: wait for it, or the reload can load the old URL under load.
    await expect(page).toHaveURL(/status=expiring/)
    await page.reload()
    await waitForHydration(page)
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await page.getByRole('button', { name: 'All cards, 2' }).click()

    // Filters sheet: type and balance; the Filters button counts them; chips remove them.
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    const filtersSheet = page.getByRole('dialog', { name: 'Filters' })
    await filtersSheet.getByRole('button', { name: 'Code / PIN', exact: true }).click()
    await filtersSheet.getByRole('button', { name: 'Known balance', exact: true }).click()
    await filtersSheet.getByRole('button', { name: 'Show 1 card' }).click()
    await expect(filtersSheet).toBeHidden()
    await expect(page.getByRole('button', { name: 'Filters (2 active)' })).toBeVisible()
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(shufersalRow).toBeVisible()
    await page.getByRole('button', { name: 'Clear all' }).click()
    await expect(page.getByRole('button', { name: 'Filters', exact: true })).toBeVisible()
    await expect(list.getByRole('listitem')).toHaveCount(2)

    // The list never received a code or PIN.
    expect(giftCardResponses.length).toBeGreaterThan(0)
    for (const body of giftCardResponses) {
      expect(body).not.toContain('6001-2345')
      expect(body).not.toContain('code_secret')
      expect(body).not.toContain('pin_secret')
    }

    // Show gift card decrypts the code and PIN.
    await shufersalRow.click()
    let detail = page.getByRole('dialog', { name: 'Shufersal' })
    await expect(detail.getByTestId('gift-card-balance')).toHaveText('₪200.00')
    await expect(detail.getByTestId('gift-card-code')).toHaveCount(0)
    await detail.getByRole('button', { name: 'Show gift card' }).click()
    await expect(detail.getByTestId('gift-card-code')).toHaveText('6001-2345-6789')
    await expect(detail.getByTestId('gift-card-pin')).toHaveText('4821')

    // Spend 75.50, undo, spend again.
    await detail.getByRole('button', { name: 'Spend' }).click()
    let amountSheet = page.getByRole('dialog', { name: 'Record spending' })
    await amountSheet.getByLabel(/Amount spent/).fill('300')
    await amountSheet.getByRole('button', { name: 'Record spending' }).click()
    await expect(amountSheet.getByText('That is more than the balance (₪200.00).')).toBeVisible()
    await amountSheet.getByLabel(/Amount spent/).fill('75.50')
    await amountSheet.getByRole('button', { name: 'Record spending' }).click()
    await expect(amountSheet).toBeHidden()
    await expect(page.getByText('₪75.50 spent · ₪124.50 left')).toBeVisible()
    await expect(shufersalRow).toContainText('₪124.50')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(shufersalRow).toContainText('₪200.00')

    // Update the balance (checked on the merchant site).
    await shufersalRow.click()
    detail = page.getByRole('dialog', { name: 'Shufersal' })
    await detail.getByRole('button', { name: 'Balance' }).click()
    amountSheet = page.getByRole('dialog', { name: 'Update balance' })
    await expect(amountSheet.getByLabel(/Current balance/)).toHaveValue('200.00')
    await amountSheet.getByLabel(/Current balance/).fill('120')
    await amountSheet.getByRole('button', { name: 'Save balance' }).click()
    await expect(amountSheet).toBeHidden()
    await expect(shufersalRow).toContainText('₪120.00')

    // Spend the rest: the card is used up and deleted after the undo window.
    await shufersalRow.click()
    detail = page.getByRole('dialog', { name: 'Shufersal' })
    await detail.getByRole('button', { name: 'Spend' }).click()
    amountSheet = page.getByRole('dialog', { name: 'Record spending' })
    await amountSheet.getByLabel(/Amount spent/).fill('120')
    await amountSheet.getByRole('button', { name: 'Use full balance — card will be deleted' }).click()
    await expect(shufersalRow).toHaveCount(0)
    const hid = await householdOf(user.email)
    await expect.poll(async () => {
      const { data } = await adminClient().from('gift_cards').select('id').eq('household_id', hid!).eq('merchant', 'Shufersal')
      return data?.length
    }, { timeout: 15_000 }).toBe(0)
    await expect(summary).toContainText('1 card')

    // The second member sees the IKEA card and its image.
    const { data: household } = await adminClient().from('households').select('invite_code').eq('id', hid!).single()
    const partnerContext = await browser.newContext({ ...testInfo.project.use })
    const partnerPage = await partnerContext.newPage()
    try {
      await signUpAndJoin(partnerPage, partner, household!.invite_code)
      await openGiftCards(partnerPage)
      await partnerPage.getByRole('list', { name: 'Gift cards' }).getByRole('listitem').filter({ hasText: 'IKEA' }).click()
      const partnerDetail = partnerPage.getByRole('dialog', { name: 'IKEA' })
      await partnerDetail.getByRole('button', { name: 'Show gift card' }).click()
      await expect(partnerDetail.getByRole('img', { name: 'IKEA barcode' })).toBeVisible()
      await expect.poll(() => partnerDetail.getByRole('img', { name: 'IKEA barcode' }).evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1)
    } finally {
      await partnerContext.close()
    }
  } finally {
    await deleteObjectsOf(user.email)
    await deleteUser(partner.email)
    await deleteUser(user.email)
  }
})
