import { expect, test, type Page } from '@playwright/test'
import { ROUTES } from '../shared/routes'
import { adminClient } from '../supabase/tests/helpers'
import { signUpWithHousehold, waitForHydration } from './support/session'
import { deleteUser, newUser } from './support/users'

// FILES-009: files end to end, on the phone and desktop projects: upload (with a new group), unsupported type,
// search, group chips, preview, edit, delete with undo, then delete for real (object and row gone).
// Camera capture is checked by hand on a phone (features/FILES.md §12).

const BUCKET = 'household-files'

// 1×1 PNG and a minimal one-page PDF: real files, so previews can decode them.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
  + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
)

/** Removes the storage objects of `email`'s household (deleting the household does not cascade to Storage). */
async function deleteObjectsOf(email: string) {
  const admin = adminClient()
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = data?.users.find(u => u.email === email)
  if (!user) {
    return
  }
  const { data: membership } = await admin.from('household_members').select('household_id').eq('user_id', user.id).maybeSingle()
  if (!membership) {
    return
  }
  const hid = membership.household_id
  const { data: folders } = await admin.storage.from(BUCKET).list(hid)
  for (const folder of folders ?? []) {
    const { data: objects } = await admin.storage.from(BUCKET).list(`${hid}/${folder.name}`)
    const paths = (objects ?? []).map(o => `${hid}/${folder.name}/${o.name}`)
    if (paths.length) {
      await admin.storage.from(BUCKET).remove(paths)
    }
  }
}

async function openFiles(page: Page) {
  await page.goto(ROUTES.files)
  await waitForHydration(page)
  await expect(page.getByRole('heading', { name: 'Files', level: 1 })).toBeVisible()
}

/** Opens "Add file" and picks a file through the (hidden) file input. Returns the sheet. */
async function startUpload(page: Page, file: { name: string, mimeType: string, buffer: Buffer }) {
  await page.getByRole('button', { name: 'Add file' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add a file' })
  await expect(sheet).toBeVisible()
  await sheet.locator('input[type=file]:not([capture])').setInputFiles(file)
  return sheet
}

test('upload, search, filter, preview, edit and delete files', { tag: '@critical' }, async ({ page }, testInfo) => {
  const user = newUser(`files-${testInfo.project.name}`)
  const list = page.getByRole('list', { name: 'Files' })
  const manualRow = list.getByRole('listitem').filter({ hasText: 'Boiler manual' })
  const receiptRow = list.getByRole('listitem').filter({ hasText: 'קבלה מדיח' })
  // Unique per project: both projects run at once against one database.
  const editedName = `Dishwasher receipt ${testInfo.project.name}`

  try {
    await signUpWithHousehold(page, user)
    await openFiles(page)
    await expect(page.getByText('No files yet')).toBeVisible()

    // Unsupported type: refused before uploading.
    let sheet = await startUpload(page, { name: 'setup.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') })
    await expect(sheet.getByText('This file type is not supported.', { exact: false })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()

    // PDF, default group ("General files").
    sheet = await startUpload(page, { name: 'Boiler manual.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(sheet.getByText('Boiler manual.pdf')).toBeVisible()
    await sheet.getByLabel('Description').fill('Boiler manual')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toBeHidden()
    await expect(manualRow).toContainText('General files')

    // Image with a Hebrew name and description, in a group created from the picker.
    sheet = await startUpload(page, { name: 'קבלה.png', mimeType: 'image/png', buffer: PNG })
    await sheet.getByLabel('Description').fill('קבלה מדיח')
    await sheet.getByRole('button', { name: /^Group/ }).click()
    await sheet.getByLabel('Search or add group').fill('Warranties')
    await sheet.getByLabel('Search or add group').press('Enter')
    await expect(sheet.getByRole('button', { name: /^Group/ })).toContainText('Warranties')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toBeHidden()
    await expect(receiptRow).toContainText('Warranties')
    // Image rows get a thumbnail.
    await expect(receiptRow.locator('img')).toHaveJSProperty('complete', true)

    // Saved: both still there after a reload, newest first.
    await page.reload()
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await expect(list.getByRole('listitem').first()).toContainText('קבלה מדיח')

    // Search matches description and filename; chips filter by group.
    const search = page.getByLabel('Search files')
    await search.fill('boiler')
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(manualRow).toBeVisible()
    await search.fill('קבלה.png')
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(receiptRow).toBeVisible()
    await search.fill('nothing like this')
    await expect(page.getByText('No matching files')).toBeVisible()
    await page.getByRole('button', { name: 'Clear search and filter' }).click()
    await page.getByRole('button', { name: 'Warranties', exact: true }).click()
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(receiptRow).toBeVisible()
    await page.getByRole('button', { name: 'General files', exact: true }).click()
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(manualRow).toBeVisible()
    await page.getByRole('button', { name: 'All', exact: true }).click()

    // Preview: the image is loaded through a signed URL.
    await receiptRow.getByRole('button').click()
    const preview = page.getByRole('dialog', { name: 'קבלה מדיח' })
    const image = preview.getByRole('img', { name: 'קבלה מדיח' })
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1)
    await expect(preview.getByRole('link', { name: 'Open' })).toHaveAttribute('href', /\/storage\/v1\/object\/sign\//)

    // Edit: new description, back to "General files".
    await preview.getByRole('button', { name: 'Edit' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit file' })
    await edit.getByLabel('Description').fill(editedName)
    await edit.getByRole('button', { name: /^Group/ }).click()
    await edit.getByRole('option', { name: 'General files' }).getByRole('button').click()
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    const editedRow = list.getByRole('listitem').filter({ hasText: editedName })
    await expect(editedRow).toContainText('General files')
    await page.reload()
    await expect(editedRow).toContainText('General files')

    // Delete with undo: the row comes back and nothing was deleted.
    await editedRow.getByRole('button').click()
    await page.getByRole('dialog', { name: editedName }).getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(`Deleted “${editedName}”`)).toBeVisible()
    await expect(editedRow).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(editedRow).toBeVisible()

    // Delete for real: the request goes out when the undo window ends; object and row are gone.
    const { data: before } = await adminClient().from('files').select('id, storage_path').eq('description', editedName).single()
    expect(before).not.toBeNull()
    await editedRow.getByRole('button').click()
    const deleted = page.waitForResponse(
      response => response.url().includes(`/api/files/${before!.id}`) && response.request().method() === 'DELETE',
      { timeout: 20_000 },
    )
    await page.getByRole('dialog', { name: editedName }).getByRole('button', { name: 'Delete' }).click()
    expect((await deleted).status()).toBe(204)
    await page.reload()
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(editedRow).toHaveCount(0)
    const { data: row } = await adminClient().from('files').select('id').eq('id', before!.id)
    expect(row).toEqual([])
    const folder = before!.storage_path.slice(0, before!.storage_path.lastIndexOf('/'))
    const { data: objects } = await adminClient().storage.from(BUCKET).list(folder)
    expect(objects ?? []).toEqual([])
  } finally {
    await deleteObjectsOf(user.email)
    await deleteUser(user.email)
  }
})
