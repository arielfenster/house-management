import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { ROUTES } from '../shared/routes'
import { signUpAndJoin, signUpWithHousehold, waitForHydration } from './support/session'
import { deleteUser, inviteCodeOf, newUser } from './support/users'

// PWA-007 (D37): the shopping list offline — changes queue on the device, the app starts with no network (service
// worker shell + saved copy), and queued changes sync in order when the connection is back (delete wins).

function addInput(page: Page) {
  return page.getByLabel('Add an item', { exact: true })
}

function item(page: Page, name: string) {
  return page.getByRole('checkbox', { name: `Got ${name}` })
}

function syncStatus(page: Page) {
  return page.getByTestId('shopping-sync-status')
}

async function addItem(page: Page, name: string) {
  await addInput(page).fill(name)
  await addInput(page).press('Enter')
  await expect(item(page, name)).toBeVisible()
}

/** Opens the shopping list online and waits for the service worker to control the page (needed to start offline). */
async function openShoppingOnline(page: Page) {
  await page.goto(ROUTES.shopping)
  await waitForHydration(page)
  await expect(page.getByRole('heading', { name: 'Shopping', level: 1 })).toBeVisible()
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready
    return navigator.serviceWorker.controller !== null
  })
}

async function goOffline(context: BrowserContext, page: Page) {
  await context.setOffline(true)
  await expect(syncStatus(page)).toContainText('Offline')
}

test('changes made offline survive a restart without network and sync when back online', { tag: '@critical' }, async ({ context, page }, testInfo) => {
  const user = newUser(`offline-shop-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)
    await openShoppingOnline(page)
    await addItem(page, 'Milk')
    await addItem(page, 'Bread')
    await expect(page.locator('li[data-pending]')).toHaveCount(0)

    await goOffline(context, page)
    // Sections are read-only offline.
    await expect(page.getByRole('button', { name: 'New section' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Arrange' })).toBeHidden()

    await addItem(page, 'Eggs')
    await item(page, 'Milk').click()
    await expect(item(page, 'Milk')).toHaveCount(0)
    await page.getByRole('button', { name: 'Edit Bread' }).click()
    await page.getByLabel('Item name').fill('Sourdough')
    await page.getByLabel('Item name').press('Enter')
    await expect(item(page, 'Sourdough')).toBeVisible()
    await expect(syncStatus(page)).toContainText('3 changes will sync')

    // Restart with no network: the service worker serves the app shell; the list comes from the device.
    await page.reload()
    await waitForHydration(page)
    await expect(page.getByRole('heading', { name: 'Shopping', level: 1 })).toBeVisible()
    await expect(item(page, 'Eggs')).toBeVisible()
    await expect(item(page, 'Sourdough')).toBeVisible()
    await expect(item(page, 'Milk')).toHaveCount(0)
    await expect(syncStatus(page)).toContainText('3 changes will sync')

    // Back online: sent in order, then the server's list is shown.
    await context.setOffline(false)
    await expect(page.getByText('Synced 3 offline changes.')).toBeVisible({ timeout: 15_000 })
    await expect(syncStatus(page)).toBeHidden()
    await page.reload()
    await waitForHydration(page)
    await expect(item(page, 'Eggs')).toBeVisible()
    await expect(item(page, 'Sourdough')).toBeVisible()
    await expect(item(page, 'Milk')).toHaveCount(0)
    await expect(item(page, 'Bread')).toHaveCount(0)
  } finally {
    await context.setOffline(false)
    await deleteUser(user.email)
  }
})

test('an item ticked off by the other member stays gone; an offline rename of it is skipped', async ({ browser, context, page }, testInfo) => {
  const owner = newUser(`offline-a-${testInfo.project.name}`)
  const partner = newUser(`offline-b-${testInfo.project.name}`)
  const partnerContext = await browser.newContext({
    ...testInfo.project.use,
    baseURL: testInfo.project.use.baseURL,
  })
  const partnerPage = await partnerContext.newPage()
  try {
    await signUpWithHousehold(page, owner)
    await signUpAndJoin(partnerPage, partner, await inviteCodeOf(owner.email))
    await openShoppingOnline(page)
    await addItem(page, 'Batteries')
    await expect(page.locator('li[data-pending]')).toHaveCount(0)

    await goOffline(context, page)
    await page.getByRole('button', { name: 'Edit Batteries' }).click()
    await page.getByLabel('Item name').fill('AA batteries')
    await page.getByLabel('Item name').press('Enter')
    await addItem(page, 'Light bulbs')

    // Meanwhile the partner, online, ticks it off.
    await partnerPage.goto(ROUTES.shopping)
    await waitForHydration(partnerPage)
    await partnerPage.getByRole('checkbox', { name: 'Got Batteries' }).click()
    await expect(partnerPage.getByRole('checkbox', { name: 'Got Batteries' })).toHaveCount(0)
    await partnerPage.waitForTimeout(500)

    await context.setOffline(false)
    await expect(page.getByText('Synced 1 offline change · 1 skipped (already removed from the list).')).toBeVisible({ timeout: 15_000 })
    await expect(item(page, 'AA batteries')).toHaveCount(0)
    await expect(item(page, 'Light bulbs')).toBeVisible()
    await expect(partnerPage.getByRole('checkbox', { name: 'Got Light bulbs' })).toBeVisible()
  } finally {
    await context.setOffline(false)
    await partnerContext.close()
    await deleteUser(owner.email)
    await deleteUser(partner.email)
  }
})
