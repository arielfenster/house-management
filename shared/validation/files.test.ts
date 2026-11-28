import * as v from 'valibot'
import { describe, expect, it } from 'vitest'
import { FILE_DESCRIPTION_MAX } from '../files'
import { fileFormSchema, fileFormToColumns } from './files'

describe('fileFormSchema', () => {
  it('trims the description and maps an empty group to null', () => {
    const parsed = v.parse(fileFormSchema, { description: '  קבלה מדיח  ', groupId: '' })
    expect(fileFormToColumns(parsed)).toEqual({
      description: 'קבלה מדיח',
      group_id: null,
    })
  })

  it('keeps a chosen group', () => {
    expect(fileFormToColumns(v.parse(fileFormSchema, { description: '', groupId: 'g1' })).group_id).toBe('g1')
  })

  it('rejects a description over the limit', () => {
    const result = v.safeParse(fileFormSchema, { description: 'a'.repeat(FILE_DESCRIPTION_MAX + 1), groupId: '' })
    expect(result.success).toBe(false)
  })
})
