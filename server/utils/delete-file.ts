import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { FileDeleteError } from '../../shared/validation/files'

/** The private bucket (supabase/migrations/*_files_storage.sql). */
const BUCKET = 'household-files'

export type DeleteFileResult =
  | { ok: true }
  | { ok: false, status: 404 | 500 | 502, code: FileDeleteError }

/**
 * Deletes a file as the user behind `client` (docs/04 "Storage", features/FILES.md §10): RLS decides whether the
 * row is visible, the storage policies whether the object may be removed. Order: object first, then the row.
 * - Storage delete fails → the row is kept (the file stays listed and the user can retry): 502.
 * - Object already missing → removing it is a no-op, so the row is deleted (cleans up a broken entry).
 * - Row delete fails after the object is gone → 500; retrying works (the object removal is then a no-op).
 */
export async function deleteFile(client: SupabaseClient<Database>, id: string): Promise<DeleteFileResult> {
  const { data: row, error: readError } = await client.from('files').select('storage_path').eq('id', id).maybeSingle()
  if (readError) {
    return {
      ok: false,
      status: 500,
      code: 'metadata_delete_failed',
    }
  }
  if (!row) {
    return {
      ok: false,
      status: 404,
      code: 'file_not_found',
    }
  }

  const { error: storageError } = await client.storage.from(BUCKET).remove([row.storage_path])
  if (storageError) {
    return {
      ok: false,
      status: 502,
      code: 'storage_delete_failed',
    }
  }

  const { data: deleted, error: deleteError } = await client.from('files').delete().eq('id', id).select('id')
  if (deleteError || !deleted.length) {
    return {
      ok: false,
      status: 500,
      code: 'metadata_delete_failed',
    }
  }
  return {
    ok: true,
  }
}
