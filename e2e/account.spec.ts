import { expect, test, type Page } from '@playwright/test'
import { signUpWithHousehold, waitForHydration } from './support/session'
import { deleteUser, newUser } from './support/users'

// Account sheet: change your own name (FB-007) and the household's (FB-008).

async function openAccount(page: Page) {
  // Phones: the header icon; desktop: the sidebar footer. Both are labelled the same; use the visible one.
  await page.getByRole('button', { name: 'Household and account' }).filter({ visible: true }).first().click()
  return page.getByRole('dialog')
}

test('FB-007: change your name; it is saved and shown in the assignee filter', async ({ page }, testInfo) => {
  const user = newUser(`account-name-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)
    let sheet = await openAccount(page)
    const name = sheet.getByLabel('Your name')
    await expect(name).toHaveValue(user.displayName)
    // Blank is refused.
    await name.fill('   ')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet.getByRole('alert')).toHaveText('Enter your name.')
    await name.fill('אריאל')
    await name.press('Enter')
    await expect(page.getByText('Your name was saved.')).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeHidden()
    await page.keyboard.press('Escape')

    await page.reload()
    await waitForHydration(page)
    sheet = await openAccount(page)
    await expect(sheet.getByLabel('Your name')).toHaveValue('אריאל')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Filters' }).getByRole('group', { name: 'Assigned to' })).toContainText('אריאל')
  } finally {
    await deleteUser(user.email)
  }
})

test('FB-008: rename the household; the sheet title follows and it is saved', async ({ page }, testInfo) => {
  const user = newUser(`account-home-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user, 'E2E home')
    let sheet = await openAccount(page)
    await expect(sheet.getByRole('heading', { name: 'E2E home' })).toBeVisible()
    const name = sheet.getByLabel('Household name')
    await name.fill('הבית שלנו')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Household renamed.')).toBeVisible()
    await expect(sheet.getByRole('heading', { name: 'הבית שלנו' })).toBeVisible()
    await page.keyboard.press('Escape')

    await page.reload()
    await waitForHydration(page)
    sheet = await openAccount(page)
    await expect(sheet.getByLabel('Household name')).toHaveValue('הבית שלנו')
  } finally {
    await deleteUser(user.email)
  }
})
