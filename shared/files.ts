/**
 * Files rules shared by the client and tests (features/FILES.md §9). The bucket enforces the same size limit
 * and MIME allow-list (supabase/migrations/*_files_storage.sql); keep both in sync.
 */

/** 15 MB: bucket `file_size_limit` and the `files.size_bytes` check. */
export const FILE_MAX_BYTES = 15 * 1024 * 1024

/** `files.description` check. */
export const FILE_DESCRIPTION_MAX = 500

/** `files.original_name` check. */
export const FILE_ORIGINAL_NAME_MAX = 255

/** What a file with no group (`group_id` null) is called (D25). */
export const DEFAULT_GROUP_LABEL = 'General files'

/** Allowed MIME types, by lower-case extension (used when the browser reports no type, e.g. HEIC on desktop). */
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export const ALLOWED_MIME_TYPES: readonly string[] = [...new Set(Object.values(MIME_BY_EXTENSION))]

/** `accept` attribute for the file picker. */
export const FILE_ACCEPT = [
  ...Object.keys(MIME_BY_EXTENSION).map(ext => `.${ext}`),
  ...ALLOWED_MIME_TYPES,
].join(',')

/** Lower-case extension (1–10 letters/digits after the last dot), or '' when there is none. */
function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1) : ''
  return /^[A-Za-z0-9]{1,10}$/.test(ext) ? ext.toLowerCase() : ''
}

/**
 * The MIME type to store and send for a picked file: the browser's type when it is allowed, else the type
 * implied by the extension (browsers often report '' or application/octet-stream for HEIC/Office files).
 * Null when the file is not an allowed type.
 */
export function resolveMimeType(name: string, browserType: string): string | null {
  const type = browserType.toLowerCase()
  if (ALLOWED_MIME_TYPES.includes(type)) {
    return type
  }
  return MIME_BY_EXTENSION[extensionOf(name)] ?? null
}

const SAFE_NAME_MAX = 100

/**
 * Object-key-safe file name: Supabase Storage keys are ASCII-only, so anything else (spaces, Hebrew, symbols)
 * becomes `_`. The real name is kept in `files.original_name`. The row id in the path keeps keys unique.
 */
export function sanitizeFileName(name: string): string {
  const ext = extensionOf(name)
  const base = (ext ? name.slice(0, name.lastIndexOf('.')) : name)
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
  const room = SAFE_NAME_MAX - (ext ? ext.length + 1 : 0)
  const safeBase = base.slice(0, room).replace(/[._]+$/, '') || 'file'
  return ext ? `${safeBase}.${ext}` : safeBase
}

/** Object path in the `household-files` bucket, equal to `files.storage_path`: `{household}/{file id}/{name}`. */
export function storagePathFor(householdId: string, fileId: string, name: string): string {
  return `${householdId}/${fileId}/${sanitizeFileName(name)}`
}

export type FileCheck =
  | { ok: true, mimeType: string }
  | { ok: false, error: string }

/** Client pre-check before upload (the bucket enforces the same rules). */
export function checkFile(file: { name: string, type: string, size: number }): FileCheck {
  const mimeType = resolveMimeType(file.name, file.type)
  if (!mimeType) {
    return {
      ok: false,
      error: 'This file type is not supported. Use an image, PDF, text, Word or Excel file.',
    }
  }
  if (file.size > FILE_MAX_BYTES) {
    return {
      ok: false,
      error: 'This file is larger than 15 MB.',
    }
  }
  return {
    ok: true,
    mimeType,
  }
}

/** Short human size: `850 B`, `12 KB`, `3.4 MB`. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  const mb = bytes / (1024 * 1024)
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/** Original name trimmed to the column limit, keeping the extension. */
export function clampOriginalName(name: string): string {
  const trimmed = name.trim() || 'file'
  if (trimmed.length <= FILE_ORIGINAL_NAME_MAX) {
    return trimmed
  }
  const ext = extensionOf(trimmed)
  const keep = FILE_ORIGINAL_NAME_MAX - (ext ? ext.length + 1 : 0)
  return ext ? `${trimmed.slice(0, keep)}.${ext}` : trimmed.slice(0, FILE_ORIGINAL_NAME_MAX)
}

/** What the list filter needs from a file. */
export interface FilterableFile {
  description: string
  originalName: string
  groupId: string | null
}

/** Group filter: all files, files with no group ("General files"), or one group. */
export type GroupFilter =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'group', id: string }

/**
 * Files matching the search text and group filter (FILES-005). Search is a case-insensitive substring match on
 * description or filename (Hebrew works as-is); every whitespace-separated word must match.
 */
export function filterFiles<T extends FilterableFile>(files: readonly T[], query: string, group: GroupFilter): T[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return files.filter((file) => {
    if (group.kind === 'none' && file.groupId !== null) {
      return false
    }
    if (group.kind === 'group' && file.groupId !== group.id) {
      return false
    }
    const haystack = `${file.description}\n${file.originalName}`.toLocaleLowerCase()
    return words.every(word => haystack.includes(word))
  })
}
