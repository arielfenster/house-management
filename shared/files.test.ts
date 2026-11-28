import { describe, expect, it } from 'vitest'
import {
  ALLOWED_MIME_TYPES,
  FILE_MAX_BYTES,
  FILE_ORIGINAL_NAME_MAX,
  checkFile,
  clampOriginalName,
  filterFiles,
  formatFileSize,
  resolveMimeType,
  sanitizeFileName,
  storagePathFor,
} from './files'

describe('resolveMimeType', () => {
  it('keeps an allowed browser type', () => {
    expect(resolveMimeType('photo.jpg', 'image/jpeg')).toBe('image/jpeg')
    expect(resolveMimeType('x', 'APPLICATION/PDF')).toBe('application/pdf')
  })

  it('falls back to the extension when the browser reports nothing useful', () => {
    expect(resolveMimeType('IMG_0001.HEIC', '')).toBe('image/heic')
    expect(resolveMimeType('report.docx', 'application/octet-stream')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
  })

  it('rejects anything else', () => {
    expect(resolveMimeType('setup.exe', 'application/x-msdownload')).toBeNull()
    expect(resolveMimeType('archive.zip', '')).toBeNull()
    expect(resolveMimeType('noextension', '')).toBeNull()
  })

  it('matches the bucket allow-list (12 types)', () => {
    expect(ALLOWED_MIME_TYPES).toHaveLength(12)
  })
})

describe('sanitizeFileName', () => {
  it('keeps simple ASCII names', () => {
    expect(sanitizeFileName('boiler-manual_v2.pdf')).toBe('boiler-manual_v2.pdf')
  })

  it('replaces spaces, Hebrew and symbols, lower-cases the extension', () => {
    expect(sanitizeFileName('קבלה מדיח כלים.JPG')).toBe('file.jpg')
    expect(sanitizeFileName('My receipt (1) #2.png')).toBe('My_receipt_1_2.png')
    expect(sanitizeFileName('Café menu.pdf')).toBe('Cafe_menu.pdf')
  })

  it('never produces an empty name, a leading dot or a slash', () => {
    expect(sanitizeFileName('.hidden')).toBe('hidden')
    expect(sanitizeFileName('../../etc/passwd')).toBe('etc_passwd')
    expect(sanitizeFileName('')).toBe('file')
  })

  it('limits the length but keeps the extension', () => {
    const name = sanitizeFileName(`${'a'.repeat(300)}.pdf`)
    expect(name.length).toBe(100)
    expect(name.endsWith('.pdf')).toBe(true)
  })
})

describe('storagePathFor', () => {
  it('builds {household}/{id}/{safe name}', () => {
    expect(storagePathFor('h', 'f', 'a b.txt')).toBe('h/f/a_b.txt')
  })
})

describe('checkFile', () => {
  it('accepts an allowed file within the limit', () => {
    expect(checkFile({ name: 'a.pdf', type: 'application/pdf', size: FILE_MAX_BYTES })).toEqual({
      ok: true,
      mimeType: 'application/pdf',
    })
  })

  it('rejects a disallowed type or a file over 15 MB', () => {
    expect(checkFile({ name: 'a.exe', type: '', size: 1 }).ok).toBe(false)
    expect(checkFile({ name: 'a.pdf', type: 'application/pdf', size: FILE_MAX_BYTES + 1 })).toEqual({
      ok: false,
      error: 'This file is larger than 15 MB.',
    })
  })
})

describe('formatFileSize', () => {
  it('formats bytes, KB and MB', () => {
    expect(formatFileSize(850)).toBe('850 B')
    expect(formatFileSize(12 * 1024)).toBe('12 KB')
    expect(formatFileSize(3.4 * 1024 * 1024)).toBe('3.4 MB')
    expect(formatFileSize(14.6 * 1024 * 1024)).toBe('15 MB')
  })
})

describe('clampOriginalName', () => {
  it('trims and keeps the extension within the column limit', () => {
    expect(clampOriginalName('  a.pdf ')).toBe('a.pdf')
    const long = clampOriginalName(`${'א'.repeat(400)}.pdf`)
    expect(long.length).toBe(FILE_ORIGINAL_NAME_MAX)
    expect(long.endsWith('.pdf')).toBe(true)
  })
})

describe('filterFiles', () => {
  const files = [
    { id: 1, description: 'Boiler manual', originalName: 'ariston.pdf', groupId: 'manuals' },
    { id: 2, description: 'קבלה מדיח', originalName: 'IMG_0001.jpg', groupId: 'receipts' },
    { id: 3, description: '', originalName: 'Lease 2026.pdf', groupId: null },
  ]
  const ids = (list: { id: number }[]) => list.map(f => f.id)

  it('returns everything for an empty query and the "all" filter', () => {
    expect(ids(filterFiles(files, '  ', { kind: 'all' }))).toEqual([1, 2, 3])
  })

  it('searches description and filename, ignoring case, every word must match', () => {
    expect(ids(filterFiles(files, 'BOILER', { kind: 'all' }))).toEqual([1])
    expect(ids(filterFiles(files, 'ariston', { kind: 'all' }))).toEqual([1])
    expect(ids(filterFiles(files, 'מדיח', { kind: 'all' }))).toEqual([2])
    expect(ids(filterFiles(files, 'lease 2026', { kind: 'all' }))).toEqual([3])
    expect(ids(filterFiles(files, 'boiler lease', { kind: 'all' }))).toEqual([])
  })

  it('filters by group, or by no group ("General files")', () => {
    expect(ids(filterFiles(files, '', { kind: 'group', id: 'receipts' }))).toEqual([2])
    expect(ids(filterFiles(files, '', { kind: 'none' }))).toEqual([3])
    expect(ids(filterFiles(files, 'pdf', { kind: 'group', id: 'manuals' }))).toEqual([1])
  })
})
