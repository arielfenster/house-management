/** The private bucket for files and gift-card attachments (supabase/migrations/*_files_storage.sql, D26). */
export const FILES_BUCKET = 'household-files'

export interface StorageUploadInput {
  /** Object path inside FILES_BUCKET. */
  path: string
  file: Blob
  /** Allowed MIME type (the browser's type may be empty for HEIC files). */
  mimeType: string
  /** 0–1 while the bytes are sent. */
  onProgress?: (fraction: number) => void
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
 * Uploads one object as the signed-in user (storage policies apply), shared by Files (FILES-004) and gift-card
 * attachments (GIFT-007). XHR straight to the Storage REST API because supabase-js uploads with fetch, which
 * reports no upload progress. Never overwrites (`x-upsert: false`).
 */
export function useStorageUpload() {
  const supabase = useSupabaseClient()
  const config = useRuntimeConfig()

  /** Resolves to an error message, or null on success. */
  async function uploadObject(input: StorageUploadInput): Promise<string | null> {
    const { data: auth } = await supabase.auth.getSession()
    const token = auth.session?.access_token
    if (!token) {
      return 'Your session has expired. Please sign in again.'
    }
    const { url, key } = config.public.supabase as { url: string, key: string }
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${url}/storage/v1/object/${FILES_BUCKET}/${input.path}`)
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

  /** Best-effort removal (cleanup of an object no row points to). */
  async function removeObject(path: string): Promise<void> {
    await supabase.storage.from(FILES_BUCKET).remove([path])
  }

  return {
    uploadObject,
    removeObject,
  }
}
