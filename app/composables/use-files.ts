import { useEventListener } from '@vueuse/core'
import { toast } from 'vue-sonner'
import { clampOriginalName, storagePathFor } from '#shared/files'
import { API_ROUTES } from '#shared/routes'
import { fileDeleteErrorMessage, type FileFormColumns } from '#shared/validation/files'

/** The private bucket (supabase/migrations/*_files_storage.sql). */
export const FILES_BUCKET = 'household-files'

/** A row of the files list. */
export interface FileItem {
  id: string
  description: string
  originalName: string
  mimeType: string
  sizeBytes: number
  /** null = "General files" (D25). */
  groupId: string | null
  groupName: string | null
  storagePath: string
  uploadedBy: string | null
  createdAt: string
}

const FILE_COLUMNS = 'id, description, original_name, mime_type, size_bytes, group_id, storage_path, uploaded_by, created_at, file_groups(name)'

interface FileRow {
  id: string
  description: string
  original_name: string
  mime_type: string
  size_bytes: number
  group_id: string | null
  storage_path: string
  uploaded_by: string | null
  created_at: string
  file_groups: { name: string } | null
}

function toItem(row: FileRow): FileItem {
  return {
    id: row.id,
    description: row.description,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    groupId: row.group_id,
    groupName: row.file_groups?.name ?? null,
    storagePath: row.storage_path,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
  }
}

export interface UploadInput {
  file: File
  /** Allowed MIME type from checkFile (the browser's type may be empty for HEIC/Office files). */
  mimeType: string
  columns: FileFormColumns
  /** 0–1 while the bytes are sent. */
  onProgress?: (fraction: number) => void
}

const UNDO_TOAST_MS = 8000

/** Error code from a failed $fetch to our API (statusMessage carries the stable code). */
function apiErrorCode(error: unknown): string | undefined {
  const e = error as { data?: { statusMessage?: string }, statusMessage?: string } | null
  return e?.data?.statusMessage ?? e?.statusMessage
}

/** Storage REST error body → message for the form. */
function uploadErrorMessage(status: number, body: string): string {
  if (status === 413 || /maximum allowed size/i.test(body)) {
    return 'This file is larger than 15 MB.'
  }
  if (status === 415 || /mime type/i.test(body)) {
    return 'This file type is not supported.'
  }
  if (status === 0) {
    return 'Upload failed. Check your connection and try again.'
  }
  return 'Upload failed. Please try again.'
}

/**
 * The household's files (newest first), and the upload flow (FILES-004, docs/04 "Storage"): the object is
 * uploaded first (storage policies check the household in its path), then the metadata row is inserted; if the
 * insert fails the object is removed again (best effort) so no orphan is left. Deleting goes through
 * DELETE /api/files/:id (FILES-008). Reads and writes run as the user.
 */
export function useFiles() {
  const supabase = useSupabaseClient()
  const config = useRuntimeConfig()
  const { membership } = useMembership()
  const householdId = computed(() => membership.value?.householdId ?? null)

  const { data, pending, error, refresh } = useAsyncData(
    'files',
    async (): Promise<FileItem[]> => {
      if (!householdId.value) {
        return []
      }
      const { data: rows, error: queryError } = await supabase
        .from('files')
        .select(FILE_COLUMNS)
        .eq('household_id', householdId.value)
        .order('created_at', { ascending: false })
      if (queryError) {
        throw createError({ statusCode: 500, statusMessage: 'Could not load files.' })
      }
      return rows.map(toItem)
    },
    {
      watch: [householdId],
      default: () => [],
    },
  )

  // Deletes wait for the undo window (see deleteFile); their rows stay hidden meanwhile, even across refreshes.
  const pendingDeletes = new Map<string, ReturnType<typeof setTimeout>>()
  const hiddenIds = ref(new Set<string>())
  const files = computed(() => data.value.filter(f => !hiddenIds.value.has(f.id)))

  function unhide(id: string) {
    const next = new Set(hiddenIds.value)
    next.delete(id)
    hiddenIds.value = next
  }

  if (import.meta.client) {
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        // The other member may have added or changed files.
        void refresh()
      } else {
        // Leaving the app ends the undo window: delete now rather than risk the request never being sent.
        flushDeletes()
      }
    })
  }

  function replace(id: string, next: FileItem | null) {
    const rest = data.value.filter(f => f.id !== id)
    data.value = next
      ? [next, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : rest
  }

  /** POSTs the object to the Storage REST API with XHR: supabase-js uses fetch, which reports no upload progress. */
  async function sendObject(path: string, input: UploadInput): Promise<string | null> {
    const { data: auth } = await supabase.auth.getSession()
    const token = auth.session?.access_token
    if (!token) {
      return 'Your session has expired. Please sign in again.'
    }
    const { url, key } = config.public.supabase as { url: string, key: string }
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${url}/storage/v1/object/${FILES_BUCKET}/${path}`)
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      xhr.setRequestHeader('apikey', key)
      xhr.setRequestHeader('Content-Type', input.mimeType)
      xhr.setRequestHeader('x-upsert', 'false')
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          input.onProgress?.(event.loaded / event.total)
        }
      }
      xhr.onload = () => {
        resolve(xhr.status >= 200 && xhr.status < 300 ? null : uploadErrorMessage(xhr.status, xhr.responseText))
      }
      xhr.onerror = () => resolve(uploadErrorMessage(0, ''))
      xhr.send(input.file)
    })
  }

  /** Uploads a file and saves its metadata. Resolves to an error message, or null on success. */
  async function upload(input: UploadInput): Promise<string | null> {
    if (!householdId.value) {
      return 'Could not upload. Please try again.'
    }
    const id = crypto.randomUUID()
    const storagePath = storagePathFor(householdId.value, id, input.file.name)

    const uploadError = await sendObject(storagePath, input)
    if (uploadError) {
      return uploadError
    }

    const { data: row, error: insertError } = await supabase
      .from('files')
      .insert({
        id,
        household_id: householdId.value,
        group_id: input.columns.group_id,
        description: input.columns.description,
        storage_path: storagePath,
        original_name: clampOriginalName(input.file.name),
        mime_type: input.mimeType,
        size_bytes: input.file.size,
      })
      .select(FILE_COLUMNS)
      .single()
    if (insertError || !row) {
      // No metadata row: remove the object so it does not linger unseen (best effort).
      await supabase.storage.from(FILES_BUCKET).remove([storagePath])
      return 'Could not save the file. Please try again.'
    }
    replace(row.id, toItem(row))
    return null
  }

  /** Saves description and group (FILES-007). Resolves to an error message, or null on success. */
  async function updateFile(id: string, columns: FileFormColumns): Promise<string | null> {
    const { data: row, error: updateError } = await supabase
      .from('files')
      .update(columns)
      .eq('id', id)
      .select(FILE_COLUMNS)
      .single()
    if (updateError || !row) {
      // No row back: deleted meanwhile, or the group was deleted by the other member.
      await refresh()
      return 'Could not save the file. Please try again.'
    }
    replace(row.id, toItem(row))
    return null
  }

  async function deleteNow(file: FileItem) {
    pendingDeletes.delete(file.id)
    try {
      await $fetch(API_ROUTES.file(file.id), { method: 'DELETE' })
      replace(file.id, null)
    } catch (err) {
      const code = apiErrorCode(err)
      if (code === 'file_not_found') {
        // Already gone (deleted by the other member): nothing to restore.
        replace(file.id, null)
      } else {
        // Storage or row delete failed: the file stays listed so it can be retried (features/FILES.md §10).
        toast.error(fileDeleteErrorMessage(code))
      }
    }
    unhide(file.id)
  }

  function flushDeletes() {
    for (const [id, timer] of pendingDeletes) {
      clearTimeout(timer)
      const file = data.value.find(f => f.id === id)
      if (file) {
        void deleteNow(file)
      }
    }
  }

  /**
   * Delete with undo (FILES-008): the row disappears at once; DELETE /api/files/:id (object, then row) runs when
   * the undo window ends, so Undo loses nothing.
   */
  function deleteFile(file: FileItem) {
    hiddenIds.value = new Set([...hiddenIds.value, file.id])
    pendingDeletes.set(file.id, setTimeout(() => void deleteNow(file), UNDO_TOAST_MS))
    toast(`Deleted “${file.description || file.originalName}”`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          clearTimeout(pendingDeletes.get(file.id))
          pendingDeletes.delete(file.id)
          unhide(file.id)
        },
      },
    })
  }

  return {
    files,
    pending,
    error,
    refresh,
    upload,
    updateFile,
    deleteFile,
  }
}
