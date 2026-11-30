import { expect, test, type Page } from '@playwright/test'
import { ROUTES } from '../shared/routes'
import { signUpAndJoin, signUpWithHousehold, waitForHydration } from './support/session'
import { deleteUser, inviteCodeOf, newUser } from './support/users'

// PWA-008 (D37): completing tasks offline — queued on the device, kept across a restart with no network, synced when
// the connection is back; a task someone else completed first is skipped. Other changes need the connection.

function task(page: Page, title: string) {
  return page.getByRole('checkbox', { name: `Complete ${title}` })
}

function syncStatus(page: Page) {
  return page.getByTestId('tasks-sync-status')
}

async function quickAdd(page: Page, title: string) {
  await page.getByLabel('Quick add a task').fill(title)
  await page.getByLabel('Quick add a task').press('Enter')
  await expect(task(page, title)).toBeVisible()
}

/** The task list online, controlled by the service worker (needed to start offline). */
async function openTasksOnline(page: Page) {
  await page.goto(ROUTES.tasks)
  await waitForHydration(page)
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready
    return navigator.serviceWorker.controller !== null
  })
}

test('completions made offline survive a restart without network and sync when back online', { tag: '@critical' }, async ({ context, page }, testInfo) => {
  const user = newUser(`offline-tasks-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)
    await openTasksOnline(page)
    await quickAdd(page, 'Water plants')
    await quickAdd(page, 'Fix bathroom faucet')

    await context.setOffline(true)
    await expect(syncStatus(page)).toContainText('Offline')

    // Completing works offline; Undo takes it back out of the queue.
    await task(page, 'Water plants').click()
    await expect(page.getByText('Completed “Water plants” · will sync when you’re back online')).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(task(page, 'Water plants')).toBeVisible()
    await task(page, 'Fix bathroom faucet').click()
    await expect(task(page, 'Fix bathroom faucet')).toHaveCount(0)
    await expect(syncStatus(page)).toContainText('1 completion will sync')

    // Other changes need the connection.
    await page.getByLabel('Quick add a task').fill('Descale the kettle')
    await page.getByLabel('Quick add a task').press('Enter')
    await expect(page.getByText('You’re offline. Only completing tasks works offline.')).toBeVisible()

    // Restart with no network: the shell starts the app; the list comes from the device.
    await page.reload()
    await waitForHydration(page)
    await expect(task(page, 'Water plants')).toBeVisible()
    await expect(task(page, 'Fix bathroom faucet')).toHaveCount(0)
    await expect(syncStatus(page)).toContainText('1 completion will sync')

    await context.setOffline(false)
    await expect(page.getByText('Synced 1 offline completion.')).toBeVisible({ timeout: 15_000 })
    await expect(syncStatus(page)).toBeHidden()
    await page.reload()
    await waitForHydration(page)
    await expect(task(page, 'Water plants')).toBeVisible()
    await expect(task(page, 'Fix bathroom faucet')).toHaveCount(0)
  } finally {
    await context.setOffline(false)
    await deleteUser(user.email)
  }
})

test('a repeating task the other member completed first is skipped when the offline completion syncs', async ({ browser, context, page }, testInfo) => {
  const owner = newUser(`offline-tasks-a-${testInfo.project.name}`)
  const partner = newUser(`offline-tasks-b-${testInfo.project.name}`)
  const partnerContext = await browser.newContext({
    ...testInfo.project.use,
    baseURL: testInfo.project.use.baseURL,
  })
  const partnerPage = await partnerContext.newPage()
  try {
    await signUpWithHousehold(page, owner)
    await signUpAndJoin(partnerPage, partner, await inviteCodeOf(owner.email))
    await openTasksOnline(page)
    // A repeating task (due today): completing it moves it on, so a second completion of the same occurrence is
    // refused (409). (One-time tasks are deleted on completion; "already gone" counts as done for them.)
    await page.getByLabel('Quick add a task').fill('Take out the recycling')
    await page.getByRole('button', { name: 'New task' }).click()
    const sheet = page.getByRole('dialog', { name: 'New task' })
    await sheet.getByRole('button', { name: 'Repeats' }).click()
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()
    await quickAdd(page, 'Buy light bulbs')

    await context.setOffline(true)
    await expect(syncStatus(page)).toContainText('Offline')
    await task(page, 'Take out the recycling').click()
    await expect(page.getByText(/Completed “Take out the recycling” · will sync/)).toBeVisible()
    await task(page, 'Buy light bulbs').click()
    await expect(syncStatus(page)).toContainText('2 completions will sync')

    // Meanwhile the partner, online, completes the repeating one first.
    await partnerPage.goto(ROUTES.tasks)
    await waitForHydration(partnerPage)
    await task(partnerPage, 'Take out the recycling').click()
    await expect(partnerPage.getByText(/“Take out the recycling” is next due/)).toBeVisible()

    await context.setOffline(false)
    await expect(page.getByText('Synced 1 offline completion · 1 skipped (someone else updated the task first).')).toBeVisible({ timeout: 15_000 })
    // The partner's completion stands: due again in a week; the one-time task is gone.
    await expect(page.getByRole('list', { name: 'Tasks' }).getByRole('listitem').filter({ hasText: 'Take out the recycling' })).toContainText('in 7 d')
    await expect(task(page, 'Buy light bulbs')).toHaveCount(0)
  } finally {
    await context.setOffline(false)
    await partnerContext.close()
    await deleteUser(owner.email)
    await deleteUser(partner.email)
  }
})
