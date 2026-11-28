import type { FileItem } from '~/composables/use-files'
import { FILES_BUCKET } from '~/composables/use-storage-upload'

/** Signed URL lifetimes (docs/04: short-lived, created as the user so storage policies apply). */
export const PREVIEW_URL_SECONDS = 5 * 60
const THUMBNAIL_URL_SECONDS = 60 * 60
/** Re-sign thumbnails this long before they expire. */
const THUMBNAIL_MARGIN_MS = 5 * 60 * 1000

/** Signs URLs for one file at a time (preview, open, download). Call in setup; use the function anywhere. */
export function useFileUrl() {
  const supabase = useSupabaseClient()

  /** Signed URL for any object in the bucket (files, gift-card attachments): inline, or as a download named `download`. */
  async function signPath(path: string, options: { download?: string } = {}): Promise<string | null> {
    const { data, error } = await supabase.storage
      .from(FILES_BUCKET)
      .createSignedUrl(path, PREVIEW_URL_SECONDS, options.download ? { download: options.download } : undefined)
    if (error || !data) {
      return null
    }
    return data.signedUrl
  }

  /** Signed URL to view a file inline, or to download it under its original name. Null on failure. */
  async function signFileUrl(file: FileItem, options: { download?: boolean } = {}): Promise<string | null> {
    return signPath(file.storagePath, { download: options.download ? file.originalName : undefined })
  }

  return {
    signFileUrl,
    signPath,
  }
}

/**
 * Thumbnails for image rows (features/FILES.md §6): one batch request signs every image not signed yet
 * (or about to expire). Rows without a URL show their type icon. Images are lazy-loaded by the row.
 */
export function useFileThumbnails(files: Readonly<Ref<FileItem[]>>) {
  const supabase = useSupabaseClient()
  const urls = ref(new Map<string, { url: string, expiresAt: number }>())

  async function sign(list: FileItem[]) {
    const now = Date.now()
    const paths = list
      .filter(f => f.mimeType.startsWith('image/'))
      .map(f => f.storagePath)
      .filter((path) => {
        const known = urls.value.get(path)
        return !known || known.expiresAt - THUMBNAIL_MARGIN_MS < now
      })
    if (!paths.length) {
      return
    }
    const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUrls(paths, THUMBNAIL_URL_SECONDS)
    if (error || !data) {
      return
    }
    const next = new Map(urls.value)
    const expiresAt = now + THUMBNAIL_URL_SECONDS * 1000
    for (const entry of data) {
      if (entry.path && entry.signedUrl && !entry.error) {
        next.set(entry.path, { url: entry.signedUrl, expiresAt })
      }
    }
    urls.value = next
  }

  if (import.meta.client) {
    watch(files, list => void sign(list), { immediate: true })
  }

  function thumbnailOf(file: FileItem): string | null {
    return urls.value.get(file.storagePath)?.url ?? null
  }

  return {
    thumbnailOf,
  }
}
