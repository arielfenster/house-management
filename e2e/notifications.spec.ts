import { expect, test } from '@playwright/test'
import { ROUTES } from '../shared/routes'
import { signUpWithHousehold, waitForHydration } from './support/session'
import { deleteUser, newUser } from './support/users'

// NOTIF-004/005/009/012: the Notifications page (device section, defaults saved on change, upcoming reminders) and the
// per-task "Remind me" override. A real push subscription needs a push service and a real device (NOTIF-010), so
// the device section is checked in its "off" state only.

test('reminder defaults, upcoming reminders and the per-task override', async ({ page }, testInfo) => {
  const user = newUser(`notif-${testInfo.project.name}`)

  try {
    await signUpWithHousehold(page, user)

    // A repeating task due in 5 days.
    await page.getByLabel('Quick add a task').fill('Clean AC filters')
    await page.getByRole('button', { name: 'New task' }).click()
    let sheet = page.getByRole('dialog', { name: 'New task' })
    await sheet.getByRole('button', { name: 'Repeats' }).click()
    const due = new Date()
    due.setDate(due.getDate() + 5)
    const dueIso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`
    await sheet.getByLabel('First due').fill(dueIso)
    // No "Notifications setting" entry: the form starts on "On the due date".
    await expect(sheet.getByLabel('Remind me')).toHaveValue('0')
    await expect(sheet.getByLabel('Remind me').locator('option', { hasText: /^Notifications setting/ })).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()

    // Notifications page: device section (not subscribed), defaults, upcoming list.
    await page.goto(ROUTES.notifications)
    await waitForHydration(page)
    await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible()
    await expect(page.getByTestId('push-status')).not.toHaveAttribute('data-status', 'checking', { timeout: 10_000 })
    await expect(page.getByTestId('push-status')).not.toHaveAttribute('data-status', 'on')

    const upcoming = page.getByRole('list', { name: 'Upcoming reminders' })
    await expect(upcoming.getByRole('listitem').filter({ hasText: 'Clean AC filters' })).toContainText('09:00')

    // Defaults save on change and survive a reload; the upcoming list follows them.
    // Each change is saved right away (optimistic): wait for both writes before reloading.
    const saved = (field: string) => page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/rest/v1/profiles') && (r.request().postData() ?? '').includes(field))
    const daysSaved = saved('reminder_days_before')
    await page.getByLabel('Remind me', { exact: true }).selectOption('3')
    await daysSaved
    const hourSaved = saved('reminder_hour')
    await page.getByLabel('At', { exact: true }).selectOption('20')
    await hourSaved
    await expect(upcoming.getByRole('listitem').filter({ hasText: 'Clean AC filters' })).toContainText('20:00')
    await page.reload()
    await waitForHydration(page)
    await expect(page.getByLabel('Remind me', { exact: true })).toHaveValue('3')
    await expect(page.getByLabel('At', { exact: true })).toHaveValue('20')

    // Per-task override: 7 days before, set in the task form (tap the upcoming reminder to open it).
    await upcoming.getByRole('link', { name: /Clean AC filters/ }).click()
    sheet = page.getByRole('dialog', { name: 'Edit task' })
    await expect(sheet.getByLabel('Remind me')).toBeVisible()
    // Saved with the timing it was created with.
    await expect(sheet.getByLabel('Remind me')).toHaveValue('0')
    await sheet.getByLabel('Remind me').selectOption('7')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toBeHidden()
    await page.reload()
    await waitForHydration(page)
    await page.getByRole('list', { name: 'Tasks' }).getByRole('button', { name: /Clean AC filters/ }).first().click()
    await expect(page.getByRole('dialog', { name: 'Edit task' }).getByLabel('Remind me')).toHaveValue('7')
    await page.keyboard.press('Escape')

    // One-time tasks (NOTIF-012): "Remind me" appears once a due date is set and the task joins the upcoming list.
    await page.getByRole('button', { name: 'New task' }).click()
    sheet = page.getByRole('dialog', { name: 'New task' })
    await sheet.getByLabel('Title').fill('Call the plumber')
    await expect(sheet.getByLabel('Remind me')).toBeHidden()
    await sheet.getByRole('button', { name: 'Tomorrow' }).click()
    await expect(sheet.getByLabel('Remind me')).toBeVisible()
    await sheet.getByRole('button', { name: 'No date' }).click()
    await expect(sheet.getByLabel('Remind me')).toBeHidden()
    await sheet.getByRole('button', { name: 'Tomorrow' }).click()
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()
    await page.goto(ROUTES.notifications)
    await waitForHydration(page)
    await expect(page.getByRole('list', { name: 'Upcoming reminders' }).getByRole('listitem').filter({ hasText: 'Call the plumber' })).toBeVisible()
  } finally {
    await deleteUser(user.email)
  }
})

test('due time with an hour reminder (FB-006): shown on the row and as the upcoming reminder time', async ({ page }, testInfo) => {
  const user = newUser(`notif-time-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)

    await page.getByLabel('Quick add a task').fill('Pick up the dry cleaning')
    await page.getByRole('button', { name: 'New task' }).click()
    const sheet = page.getByRole('dialog', { name: 'New task' })
    await sheet.getByRole('button', { name: 'Tomorrow' }).click()
    // Without a time "Remind me" starts on "On the due date"; adding a time switches it to "On due time".
    await expect(sheet.getByLabel('Remind me')).toHaveValue('0')
    await sheet.getByLabel('Time').fill('18:30')
    await expect(sheet.getByLabel('Remind me')).toHaveValue('h0')
    // No "24 hours before": "1 day before" covers it. "On due time" is offered first.
    await expect(sheet.getByLabel('Remind me').locator('option', { hasText: '24 hours before' })).toHaveCount(0)
    await expect(sheet.getByLabel('Remind me').locator('option').first()).toHaveText('On due time')
    await sheet.getByLabel('Remind me').selectOption({ label: '3 hours before' })
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()

    const row = page.getByRole('list', { name: 'Tasks' }).getByRole('listitem').filter({ hasText: 'Pick up the dry cleaning' })
    await expect(row).toContainText('Tomorrow 18:30')

    // Saved: the form shows the time and the hour reminder.
    await row.getByRole('button', { name: /Pick up the dry cleaning/ }).click()
    const edit = page.getByRole('dialog', { name: 'Edit task' })
    await expect(edit.getByLabel('Time')).toHaveValue('18:30')
    await expect(edit.getByLabel('Remind me').locator('option:checked')).toHaveText('3 hours before')
    await page.keyboard.press('Escape')

    await page.goto(ROUTES.notifications)
    await waitForHydration(page)
    const upcoming = page.getByRole('list', { name: 'Upcoming reminders' })
    await expect(upcoming.getByRole('listitem').filter({ hasText: 'Pick up the dry cleaning' })).toContainText('15:30')
  } finally {
    await deleteUser(user.email)
  }
})

test('overdue reminders switch (D43): on by default, saved on change', async ({ page }, testInfo) => {
  const user = newUser(`notif-overdue-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)
    await page.goto(ROUTES.notifications)
    await waitForHydration(page)
    const overdue = page.getByLabel(/Remind me every day while a task is overdue/)
    await expect(overdue).toBeChecked()
    const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/rest/v1/profiles') && (r.request().postData() ?? '').includes('overdue_reminders_enabled'))
    await overdue.uncheck()
    await saved
    await page.reload()
    await waitForHydration(page)
    await expect(page.getByLabel(/Remind me every day while a task is overdue/)).not.toBeChecked()
  } finally {
    await deleteUser(user.email)
  }
})
