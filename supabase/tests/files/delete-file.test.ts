// FILES-008: server/utils/delete-file.ts (the logic behind DELETE /api/files/:id), run with real JWT-scoped
// clients: object then row, other households refused, missing object tolerated.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { deleteFile } from '../../../server/utils/delete-file'
import { adminClient, cleanup, createWorld, type TestUser, type World } from '../helpers'

const BUCKET = 'household-files'

let w: World

async function addFile(user: TestUser, householdId: string, options: { upload?: boolean } = {}) {
  const id = randomUUID()
  const storagePath = `${householdId}/${id}/note.txt`
  if (options.upload ?? true) {
    const { error } = await user.client.storage.from(BUCKET).upload(storagePath, new Blob(['hi'], { type: 'text/plain' }), { contentType: 'text/plain' })
    if (error) {
      throw new Error(`upload failed: ${error.message}`)
    }
  }
  const { error } = await user.client.from('files').insert({
    id,
    household_id: householdId,
    storage_path: storagePath,
    original_name: 'note.txt',
    mime_type: 'text/plain',
    size_bytes: 2,
  })
  if (error) {
    throw new Error(`insert failed: ${error.message}`)
  }
  return {
    id,
    storagePath,
  }
}

async function objectExists(storagePath: string): Promise<boolean> {
  const [folder, name] = [storagePath.slice(0, storagePath.lastIndexOf('/')), storagePath.slice(storagePath.lastIndexOf('/') + 1)]
  const { data } = await adminClient().storage.from(BUCKET).list(folder)
  return (data ?? []).some(o => o.name === name)
}

async function rowExists(id: string): Promise<boolean> {
  const { data } = await adminClient().from('files').select('id').eq('id', id)
  return (data ?? []).length === 1
}

beforeAll(async () => {
  w = await createWorld()
})
afterAll(cleanup)

describe('deleteFile', () => {
  it('A2 deletes a file A1 uploaded: object and row are gone', async () => {
    const { id, storagePath } = await addFile(w.a1, w.householdA)
    expect(await objectExists(storagePath)).toBe(true)
    expect(await deleteFile(w.a2.client, id)).toEqual({ ok: true })
    expect(await objectExists(storagePath)).toBe(false)
    expect(await rowExists(id)).toBe(false)
  })

  it('B1 gets 404 and nothing is removed', async () => {
    const { id, storagePath } = await addFile(w.a1, w.householdA)
    expect(await deleteFile(w.b1.client, id)).toEqual({ ok: false, status: 404, code: 'file_not_found' })
    expect(await objectExists(storagePath)).toBe(true)
    expect(await rowExists(id)).toBe(true)
  })

  it('an unknown id is 404', async () => {
    expect(await deleteFile(w.a1.client, randomUUID())).toEqual({ ok: false, status: 404, code: 'file_not_found' })
  })

  it('a row whose object is already missing is still deleted', async () => {
    const { id } = await addFile(w.a1, w.householdA, { upload: false })
    expect(await deleteFile(w.a1.client, id)).toEqual({ ok: true })
    expect(await rowExists(id)).toBe(false)
  })
})
