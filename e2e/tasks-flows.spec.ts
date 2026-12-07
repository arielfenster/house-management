import { expect, test, type Page } from '@playwright/test'
import { signUpWithHousehold } from './support/session'
import { deleteUser, newUser } from './support/users'

// TASKS-011: the main task workflows end to end, on the phone and desktop projects:
// repeating task completion (next due date + history), inline categories/rooms with filters and search,
// grouping by room (FB-003), one-time completion deletes (FB-004), multi-select edit (FB-005), and a phone layout check.

function taskList(page: Page) {
  return page.getByRole('list', { name: 'Tasks' })
}

function row(page: Page, title: string) {
  return taskList(page).getByRole('listitem').filter({ hasText: title })
}

async function openNewTaskForm(page: Page, title: string) {
  await page.getByLabel('Quick add a task').fill(title)
  await page.getByRole('button', { name: 'New task' }).click()
  return page.getByRole('dialog', { name: 'New task' })
}

test('repeating task: completing it schedules the next one and shows when it was last done', async ({ page }, testInfo) => {
  const user = newUser(`recur-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)

    const sheet = await openNewTaskForm(page, 'Water plants')
    await sheet.getByRole('button', { name: 'Repeats' }).click()
    // "Repeats" starts the first due date at today; weekly by default.
    await expect(sheet.getByText('Due today, then every week after each completion.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()
    await expect(row(page, 'Water plants')).toContainText('Today')
    await expect(row(page, 'Water plants')).toContainText('Weekly')

    // Complete: due again in a week (completion day + interval, D10); undo toast offered.
    await page.getByRole('checkbox', { name: 'Complete Water plants' }).click()
    await expect(page.getByText(/“Water plants” is next due in 7 days/)).toBeVisible()
    await expect(row(page, 'Water plants')).toContainText('in 7 d')
    await page.reload()
    await expect(row(page, 'Water plants')).toContainText('in 7 d')

    // "Last done" in the task sheet: today, by me, on time (no history list, D40).
    await row(page, 'Water plants').getByRole('button', { name: /Water plants/ }).click()
    const history = page.getByRole('region', { name: 'Last done' })
    await expect(history).toContainText(`Last done Today by ${user.displayName}`)
    await expect(history).toContainText('On time')
    await expect(page.getByRole('dialog').getByLabel('Next due')).toBeVisible()
  } finally {
    await deleteUser(user.email)
  }
})

test('custom category and room inline, then filter, search and rename', async ({ page }, testInfo) => {
  const user = newUser(`cat-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)

    // A new category and room created from the form, auto-selected.
    const sheet = await openNewTaskForm(page, 'Prune the lemon tree')
    await sheet.getByRole('button', { name: /^Category/ }).click()
    await sheet.getByLabel('Search or add category').fill('Garden')
    await sheet.getByRole('button', { name: 'Add “Garden”' }).click()
    await expect(sheet.getByRole('button', { name: /^Category/ })).toContainText('Garden')
    await sheet.getByRole('button', { name: /^Room/ }).click()
    await sheet.getByLabel('Search or add room').fill('Yard')
    await sheet.getByLabel('Search or add room').press('Enter')
    await expect(sheet.getByRole('button', { name: /^Room/ })).toContainText('Yard')
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()
    await expect(row(page, 'Prune the lemon tree')).toContainText('Category:Garden')
    await expect(row(page, 'Prune the lemon tree')).toContainText('Room:Yard')

    // A second task in another (default) category.
    await page.getByLabel('Quick add a task').fill('Descale the kettle')
    await page.getByLabel('Quick add a task').press('Enter')
    await expect(row(page, 'Descale the kettle')).toBeVisible()

    // Filters sheet: pick the new category; the sheet shows how many tasks match.
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    const filters = page.getByRole('dialog', { name: 'Filters' })
    await filters.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'Garden' }).click()
    await expect(filters.getByRole('button', { name: 'Show 1 task' })).toBeVisible()
    await filters.getByRole('button', { name: 'Show 1 task' }).click()
    await expect(filters).toBeHidden()
    await expect(taskList(page).getByRole('listitem')).toHaveCount(1)
    await expect(row(page, 'Prune the lemon tree')).toBeVisible()
    // Active filter chip; removing it shows everything again.
    await page.getByRole('button', { name: 'Remove filter Category: Garden' }).click()
    await expect(taskList(page).getByRole('listitem')).toHaveCount(2)

    // Assignee: nothing is assigned to me yet; both tasks are unassigned.
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await filters.getByRole('group', { name: 'Assigned to' }).getByRole('button', { name: user.displayName }).click()
    await expect(filters.getByRole('button', { name: 'Show 0 tasks' })).toBeVisible()
    await filters.getByRole('group', { name: 'Assigned to' }).getByRole('button', { name: 'Unassigned' }).click()
    await expect(filters.getByRole('button', { name: 'Show 2 tasks' })).toBeVisible()
    await filters.getByRole('button', { name: 'Clear all' }).click()
    await page.keyboard.press('Escape')
    await expect(filters).toBeHidden()

    // Search (always visible above the list).
    await page.getByRole('searchbox', { name: 'Search tasks' }).fill('kettle')
    await expect(taskList(page).getByRole('listitem')).toHaveCount(1)
    await expect(row(page, 'Descale the kettle')).toBeVisible()
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(taskList(page).getByRole('listitem')).toHaveCount(2)

    // Rename the category from the form: the row follows.
    await row(page, 'Prune the lemon tree').getByRole('button', { name: /Prune the lemon tree/ }).click()
    const edit = page.getByRole('dialog', { name: 'Edit task' })
    await edit.getByRole('button', { name: /^Category/ }).click()
    await edit.getByRole('button', { name: 'Rename or delete Garden' }).click()
    await edit.getByLabel('New name for Garden').fill('Garden & yard')
    await edit.getByRole('listbox').getByRole('button', { name: 'Save' }).click()
    await expect(edit.getByRole('button', { name: /^Category/ })).toContainText('Garden & yard')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(edit).toBeHidden()
    await expect(row(page, 'Prune the lemon tree')).toContainText('Category:Garden & yard')
  } finally {
    await deleteUser(user.email)
  }
})

test('group by room: section headings like the shopping list, remembered after reload', async ({ page }, testInfo) => {
  const user = newUser(`group-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)

    const sheet = await openNewTaskForm(page, 'Water plants')
    await sheet.getByRole('button', { name: /^Room/ }).click()
    await sheet.getByLabel('Search or add room').fill('Balcony')
    await sheet.getByLabel('Search or add room').press('Enter')
    await sheet.getByLabel('Assigned to').selectOption({ label: user.displayName })
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()
    await page.getByLabel('Quick add a task').fill('Descale the kettle')
    await page.getByLabel('Quick add a task').press('Enter')
    await expect(row(page, 'Descale the kettle')).toBeVisible()

    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    const filters = page.getByRole('dialog', { name: 'Filters' })
    await filters.getByRole('group', { name: 'Group by' }).getByRole('button', { name: 'Room' }).click()
    await page.keyboard.press('Escape')

    // Headings in name order, "No room" last; the row leaves out the room its heading shows.
    const groups = page.getByTestId('task-groups')
    await expect(groups.getByRole('heading')).toHaveText([/^Balcony\s*1$/, /^No room\s*1$/])
    const balcony = page.getByRole('list', { name: 'Balcony' })
    await expect(balcony.getByRole('listitem')).toHaveCount(1)
    await expect(balcony.getByRole('listitem')).toContainText('Water plants')
    await expect(balcony.getByRole('listitem')).not.toContainText('Room:')
    await expect(page.getByRole('list', { name: 'No room' }).getByRole('listitem')).toContainText('Descale the kettle')

    // Remembered on this device.
    await page.reload()
    await expect(groups.getByRole('heading')).toHaveText([/^Balcony\s*1$/, /^No room\s*1$/])

    // By assignee: my task under my name (the row leaves my name out), "Unassigned" last.
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await filters.getByRole('group', { name: 'Group by' }).getByRole('button', { name: 'Assignee' }).click()
    await page.keyboard.press('Escape')
    await expect(groups.getByRole('heading')).toHaveText([new RegExp(`^${user.displayName}\\s*1$`), /^Unassigned\s*1$/])
    const mine = page.getByRole('list', { name: user.displayName })
    await expect(mine.getByRole('listitem')).toContainText('Water plants')
    await expect(mine.getByRole('listitem')).not.toContainText('Assigned to:')

    // Back to one list with None.
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await filters.getByRole('group', { name: 'Group by' }).getByRole('button', { name: 'None' }).click()
    await page.keyboard.press('Escape')
    await expect(groups).toBeHidden()
    await expect(taskList(page).getByRole('listitem')).toHaveCount(2)
  } finally {
    await deleteUser(user.email)
  }
})

test('completing a one-time task deletes it after the undo window (no Done tab)', async ({ page }, testInfo) => {
  const user = newUser(`done-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)
    await page.getByLabel('Quick add a task').fill('Fix bathroom faucet')
    await page.getByLabel('Quick add a task').press('Enter')
    await expect(row(page, 'Fix bathroom faucet')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /Done/ })).toHaveCount(0)

    // The completion (= delete) is sent when the undo window ends.
    const sent = page.waitForResponse(r => r.url().includes('/complete') && r.request().method() === 'POST', { timeout: 15_000 })
    await page.getByRole('checkbox', { name: 'Complete Fix bathroom faucet' }).click()
    await expect(row(page, 'Fix bathroom faucet')).toHaveCount(0)
    expect((await sent).status()).toBe(200)
    await page.reload()
    await expect(page.getByLabel('Quick add a task')).toBeVisible()
    await expect(row(page, 'Fix bathroom faucet')).toHaveCount(0)
  } finally {
    await deleteUser(user.email)
  }
})

test('multi-select: set a due date on several tasks (with Undo), then complete them together', async ({ page }, testInfo) => {
  const user = newUser(`multi-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)
    for (const title of ['Water plants', 'Descale the kettle', 'Fix bathroom faucet']) {
      await page.getByLabel('Quick add a task').fill(title)
      await page.getByLabel('Quick add a task').press('Enter')
      await expect(row(page, title)).toBeVisible()
    }

    await page.getByRole('button', { name: 'Multi-select' }).click()
    const bar = page.getByTestId('task-select-bar')
    await expect(bar).toContainText('Select tasks')
    // Tapping a row selects it (it does not open or complete it).
    await row(page, 'Water plants').getByRole('button', { name: /Water plants/ }).click()
    await page.getByRole('checkbox', { name: 'Select Descale the kettle' }).click()
    await expect(bar).toContainText('2 tasks selected')

    await bar.getByRole('button', { name: 'Due date' }).click()
    const picker = page.getByRole('dialog', { name: 'Set due date' })
    await picker.getByRole('button', { name: 'Tomorrow' }).click()
    await expect(page.getByText('Due date set for 2 tasks')).toBeVisible()
    await expect(row(page, 'Water plants')).toContainText('Tomorrow')
    await expect(row(page, 'Descale the kettle')).toContainText('Tomorrow')
    await expect(row(page, 'Fix bathroom faucet')).not.toContainText('Tomorrow')

    // Undo gives each task its own previous value back (no date).
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(row(page, 'Water plants')).not.toContainText('Tomorrow')
    await expect(row(page, 'Descale the kettle')).not.toContainText('Tomorrow')

    // Still selected: complete both; one toast; they leave the list and are gone after the undo window.
    await expect(bar).toContainText('2 tasks selected')
    const sent = page.waitForResponse(r => r.url().includes('/complete') && r.request().method() === 'POST', { timeout: 15_000 })
    await bar.getByRole('button', { name: 'Complete' }).click()
    await expect(page.getByText('Completed 2 tasks')).toBeVisible()
    await expect(bar).toBeHidden()
    await expect(row(page, 'Water plants')).toHaveCount(0)
    await expect(row(page, 'Descale the kettle')).toHaveCount(0)
    await sent
    await page.waitForTimeout(1000)
    await page.reload()
    await expect(row(page, 'Fix bathroom faucet')).toBeVisible()
    await expect(row(page, 'Water plants')).toHaveCount(0)
    await expect(row(page, 'Descale the kettle')).toHaveCount(0)
  } finally {
    await deleteUser(user.email)
  }
})

test('phone layout: no sideways scrolling, 44px touch targets, nav visible', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'phone-only check')
  const user = newUser('layout')
  try {
    await signUpWithHousehold(page, user)
    // A long title and Hebrew must truncate, not widen the page.
    for (const title of ['Call the plumber about the boiler pressure valve and the leaking expansion tank', 'לקנות מנורה חדשה לסלון ולחדר השינה']) {
      await page.getByLabel('Quick add a task').fill(title)
      await page.getByLabel('Quick add a task').press('Enter')
    }
    await expect(taskList(page).getByRole('listitem')).toHaveCount(2)

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)

    for (const target of await page.getByRole('checkbox').all()) {
      const box = await target.boundingBox()
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44)
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
    }

    // Bottom bar (not the sidebar) is the visible navigation.
    const nav = page.getByRole('navigation', { name: 'Main' })
    await expect(nav).toHaveCount(1)
    const navBox = await nav.boundingBox()
    const viewport = page.viewportSize()
    expect(navBox && viewport && navBox.y + navBox.height).toBeCloseTo(viewport!.height, -1)
  } finally {
    await deleteUser(user.email)
  }
})

test('private task: shown under "Private" above "Shared", assigned to you, and back to one list when made shared (FB-015, FB-016)', async ({ page }, testInfo) => {
  const user = newUser(`private-${testInfo.project.name}`)
  try {
    await signUpWithHousehold(page, user)

    await page.getByLabel('Quick add a task').fill('Descale the kettle')
    await page.getByLabel('Quick add a task').press('Enter')
    await expect(row(page, 'Descale the kettle')).toBeVisible()

    const sheet = await openNewTaskForm(page, 'Book a dentist')
    const visibility = sheet.getByRole('group', { name: 'Who can see this task' })
    await expect(visibility.getByRole('button', { name: 'Shared' })).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.getByLabel('Assigned to')).toBeVisible()
    await visibility.getByRole('button', { name: 'Private' }).click()
    await expect(sheet.getByText('Only you can see this task. It is assigned to you.')).toBeVisible()
    // Private tasks are assigned to their creator; the field is hidden (FB-016).
    await expect(sheet.getByLabel('Assigned to')).toBeHidden()
    await sheet.getByRole('button', { name: 'Add task' }).click()
    await expect(sheet).toBeHidden()

    const privateTasks = page.getByRole('list', { name: 'Private tasks' })
    const sharedTasks = page.getByRole('list', { name: 'Shared tasks' })
    await expect(page.getByRole('heading', { name: /^Private/ })).toBeVisible()
    await expect(privateTasks.getByRole('listitem')).toHaveText([/Book a dentist/])
    // The assignment is explicit: the row names you (FB-016).
    await expect(privateTasks.getByRole('listitem')).toContainText(`Assigned to:${user.displayName}`)
    await expect(sharedTasks.getByRole('listitem')).toHaveText([/Descale the kettle/])
    await page.reload()
    await expect(privateTasks.getByRole('listitem')).toHaveText([/Book a dentist/])

    // Grouped: the room/category headings sit inside each section.
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await page.getByRole('dialog', { name: 'Filters' }).getByRole('group', { name: 'Group by' }).getByRole('button', { name: 'Room' }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('task-section-private').getByRole('heading', { name: /^No room/ })).toBeVisible()
    await expect(page.getByTestId('task-section-shared').getByRole('heading', { name: /^No room/ })).toBeVisible()

    // Made shared again: one list, no section headings.
    await page.getByTestId('task-section-private').getByRole('button', { name: /Book a dentist/ }).click()
    const edit = page.getByRole('dialog', { name: 'Edit task' })
    await edit.getByRole('group', { name: 'Who can see this task' }).getByRole('button', { name: 'Shared' }).click()
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(page.getByTestId('task-section-private')).toBeHidden()
    await expect(page.getByTestId('task-section-all').getByRole('listitem')).toHaveCount(2)
  } finally {
    await deleteUser(user.email)
  }
})
