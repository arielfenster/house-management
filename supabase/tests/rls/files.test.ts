// FILES-003: RLS and integrity for file_groups and files, and the storage.objects policies of the
// `household-files` bucket. docs/04-AUTHORIZATION.md: files are household-shared (any member reads, edits
// description/group and deletes; insert requires uploaded_by = auth.uid()). Test list: 1 (isolation),
// 6 (spoofed household_id / uploaded_by), 8 (signed URLs).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { adminClient, anonClient, cleanup, createWorld, type Db, type TestUser, type World } from '../helpers'

const BUCKET = 'household-files'

let w: World

function textBlob(size = 10): Blob {
  return new Blob([new Uint8Array(size)], { type: 'text/plain' })
}

function pathFor(householdId: string, fileId: string, name = 'receipt.txt'): string {
  return `${householdId}/${fileId}/${name}`
}

async function groupId(householdId: string, name: string): Promise<string> {
  const { data, error } = await adminClient()
    .from('file_groups')
    .select('id')
    .eq('household_id', householdId)
    .eq('name', name)
    .single()
  if (error) {
    throw new Error(`groupId failed: ${error.message}`)
  }
  return data.id
}

async function upload(client: Db, path: string, blob: Blob = textBlob()) {
  return client.storage.from(BUCKET).upload(path, blob, { contentType: blob.type })
}

/** Uploads an object and inserts its metadata row, as `user` (the real FILES-004 order). Returns the file id. */
async function addFile(user: TestUser, householdId: string, fields: { groupId?: string | null, description?: string } = {}) {
  const id = randomUUID()
  const storagePath = pathFor(householdId, id)
  const uploaded = await upload(user.client, storagePath)
  if (uploaded.error) {
    throw new Error(`upload failed: ${uploaded.error.message}`)
  }
  const { error } = await user.client.from('files').insert({
    id,
    household_id: householdId,
    group_id: fields.groupId ?? null,
    storage_path: storagePath,
    original_name: 'receipt.txt',
    description: fields.description ?? '',
    mime_type: 'text/plain',
    size_bytes: 10,
  })
  if (error) {
    throw new Error(`files insert failed: ${error.message}`)
  }
  return {
    id,
    storagePath,
  }
}

beforeAll(async () => {
  w = await createWorld()
})
afterAll(async () => {
  // Households cascade to the metadata rows, not to storage objects.
  const admin = adminClient()
  for (const hid of [w.householdA, w.householdB]) {
    const { data: folders } = await admin.storage.from(BUCKET).list(hid)
    for (const folder of folders ?? []) {
      const { data: objects } = await admin.storage.from(BUCKET).list(`${hid}/${folder.name}`)
      const paths = (objects ?? []).map((o) => `${hid}/${folder.name}/${o.name}`)
      if (paths.length) {
        await admin.storage.from(BUCKET).remove(paths)
      }
    }
  }
  await cleanup()
})

describe('file_groups', () => {
  it('members manage groups; names are unique per household ignoring case', async () => {
    const created = await w.a1.client
      .from('file_groups')
      .insert({ household_id: w.householdA, name: 'Warranties' })
      .select('id')
      .single()
    expect(created.error).toBeNull()
    expect((await w.a2.client.from('file_groups').insert({ household_id: w.householdA, name: 'warranties' })).error?.code).toBe('23505')
    const renamed = await w.a2.client.from('file_groups').update({ name: 'Guarantees' }).eq('id', created.data!.id).select('name')
    expect(renamed.data).toEqual([{ name: 'Guarantees' }])
    expect((await w.a2.client.from('file_groups').delete().eq('id', created.data!.id).select()).data).toHaveLength(1)
  })

  it('B1 cannot see, add to, rename or delete household A groups', async () => {
    const receipts = await groupId(w.householdA, 'Receipts')
    expect((await w.b1.client.from('file_groups').select('id').eq('household_id', w.householdA)).data).toEqual([])
    expect((await w.b1.client.from('file_groups').insert({ household_id: w.householdA, name: 'Mine' })).error?.code).toBe('42501')
    expect((await w.b1.client.from('file_groups').update({ name: 'Hacked' }).eq('id', receipts).select()).data).toEqual([])
    expect((await w.b1.client.from('file_groups').delete().eq('id', receipts).select()).data).toEqual([])
  })

  it('household_id cannot be changed', async () => {
    const receipts = await groupId(w.householdA, 'Receipts')
    expect((await w.a1.client.from('file_groups').update({ household_id: w.householdB }).eq('id', receipts)).error?.code).toBe('42501')
  })
})

describe('files metadata', () => {
  it('A2 reads and edits description/group of a file A1 uploaded; uploaded_by is the uploader', async () => {
    const manuals = await groupId(w.householdA, 'Manuals')
    const { id } = await addFile(w.a1, w.householdA, { description: 'קבלה מדיח' })
    const read = await w.a2.client.from('files').select('description, uploaded_by, group_id').eq('id', id)
    expect(read.data).toEqual([{ description: 'קבלה מדיח', uploaded_by: w.a1.id, group_id: null }])
    const edited = await w.a2.client
      .from('files')
      .update({ description: 'Dishwasher receipt', group_id: manuals })
      .eq('id', id)
      .select('description, group_id')
    expect(edited.data).toEqual([{ description: 'Dishwasher receipt', group_id: manuals }])
  })

  it('only description and group are updatable', async () => {
    const { id } = await addFile(w.a1, w.householdA)
    const otherPath = pathFor(w.householdA, id, 'renamed.txt')
    expect((await w.a1.client.from('files').update({ storage_path: otherPath }).eq('id', id)).error?.code).toBe('42501')
    expect((await w.a1.client.from('files').update({ size_bytes: 1 }).eq('id', id)).error?.code).toBe('42501')
    expect((await w.a1.client.from('files').update({ household_id: w.householdB }).eq('id', id)).error?.code).toBe('42501')
  })

  it('B1 and anon cannot read, edit or delete household A files', async () => {
    const { id } = await addFile(w.a1, w.householdA)
    expect((await w.b1.client.from('files').select('id').eq('id', id)).data).toEqual([])
    expect((await anonClient().from('files').select('id').eq('id', id)).data ?? []).toEqual([])
    expect((await w.b1.client.from('files').update({ description: 'x' }).eq('id', id).select()).data).toEqual([])
    expect((await w.b1.client.from('files').delete().eq('id', id).select()).data).toEqual([])
    expect((await adminClient().from('files').select('id').eq('id', id)).data).toHaveLength(1)
  })

  it('rejects spoofed household_id and uploaded_by', async () => {
    const id = randomUUID()
    const intoA = await w.b1.client.from('files').insert({
      id,
      household_id: w.householdA,
      storage_path: pathFor(w.householdA, id),
      original_name: 'x.txt',
      mime_type: 'text/plain',
      size_bytes: 1,
    })
    expect(intoA.error?.code).toBe('42501')

    // uploaded_by is not insertable at all (it comes from auth.uid()).
    const asOther = await w.a1.client.from('files').insert({
      id: randomUUID(),
      household_id: w.householdA,
      uploaded_by: w.a2.id,
      storage_path: pathFor(w.householdA, randomUUID()),
      original_name: 'x.txt',
      mime_type: 'text/plain',
      size_bytes: 1,
    })
    expect(asOther.error?.code).toBe('42501')
  })

  it("rejects a group from another household and a path outside the row's own household/id", async () => {
    const bGroup = await groupId(w.householdB, 'Receipts')
    const id = randomUUID()
    const base = {
      id,
      household_id: w.householdA,
      original_name: 'x.txt',
      mime_type: 'text/plain',
      size_bytes: 1,
    }
    expect((await w.a1.client.from('files').insert({ ...base, storage_path: pathFor(w.householdA, id), group_id: bGroup })).error?.code).toBe('23503')
    expect((await w.a1.client.from('files').insert({ ...base, storage_path: pathFor(w.householdA, randomUUID()) })).error?.code).toBe('23514')
    expect((await w.a1.client.from('files').insert({ ...base, storage_path: `${w.householdA}/${id}/a/b.txt` })).error?.code).toBe('23514')
    expect((await w.a1.client.from('files').insert({ ...base, storage_path: pathFor(w.householdA, id), size_bytes: 15728641 })).error?.code).toBe('23514')
  })

  it('deleting a group keeps its files, with no group ("General files")', async () => {
    const group = await w.a1.client.from('file_groups').insert({ household_id: w.householdA, name: 'Temp' }).select('id').single()
    const { id } = await addFile(w.a1, w.householdA, { groupId: group.data!.id })
    await w.a2.client.from('file_groups').delete().eq('id', group.data!.id)
    expect((await w.a1.client.from('files').select('group_id').eq('id', id)).data).toEqual([{ group_id: null }])
  })
})

describe('storage objects', () => {
  it('A2 can sign a URL for A1\'s file and download it; B1 and anon cannot (test 8)', async () => {
    const { storagePath } = await addFile(w.a1, w.householdA)
    const signed = await w.a2.client.storage.from(BUCKET).createSignedUrl(storagePath, 60)
    expect(signed.error).toBeNull()
    expect((await fetch(signed.data!.signedUrl)).status).toBe(200)
    expect((await w.b1.client.storage.from(BUCKET).createSignedUrl(storagePath, 60)).error).not.toBeNull()
    expect((await anonClient().storage.from(BUCKET).createSignedUrl(storagePath, 60)).error).not.toBeNull()
    expect((await w.b1.client.storage.from(BUCKET).download(storagePath)).error).not.toBeNull()
    expect((await w.b1.client.storage.from(BUCKET).list(w.householdA)).data).toEqual([])
  })

  it('B1 and anon cannot upload into household A', async () => {
    expect((await upload(w.b1.client, pathFor(w.householdA, randomUUID()))).error).not.toBeNull()
    expect((await upload(anonClient(), pathFor(w.householdA, randomUUID()))).error).not.toBeNull()
  })

  it('objects cannot be overwritten, and malformed paths are refused', async () => {
    const { storagePath } = await addFile(w.a1, w.householdA)
    const overwrite = await w.a2.client.storage.from(BUCKET).upload(storagePath, textBlob(), { contentType: 'text/plain', upsert: true })
    expect(overwrite.error).not.toBeNull()
    expect((await upload(w.a1.client, `${w.householdA}/x.txt`)).error).not.toBeNull()
    expect((await upload(w.a1.client, `${w.householdA}/${randomUUID()}/a/b.txt`)).error).not.toBeNull()
    expect((await upload(w.a1.client, `not-a-uuid/${randomUUID()}/x.txt`)).error).not.toBeNull()
  })

  it('the bucket enforces the MIME allow-list and the 15 MB limit', async () => {
    const exe = new Blob([new Uint8Array(10)], { type: 'application/x-msdownload' })
    expect((await upload(w.a1.client, pathFor(w.householdA, randomUUID(), 'x.exe'), exe)).error).not.toBeNull()
    const big = new Blob([new Uint8Array(15728641)], { type: 'application/pdf' })
    expect((await upload(w.a1.client, pathFor(w.householdA, randomUUID(), 'big.pdf'), big)).error).not.toBeNull()
  })

  it('B1 cannot delete A objects; A2 can', async () => {
    const { storagePath } = await addFile(w.a1, w.householdA)
    expect((await w.b1.client.storage.from(BUCKET).remove([storagePath])).data).toEqual([])
    const removed = await w.a2.client.storage.from(BUCKET).remove([storagePath])
    expect(removed.data?.map((o) => o.name)).toEqual([storagePath])
  })
})
