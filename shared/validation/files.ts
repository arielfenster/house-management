import * as v from 'valibot'
import { FILE_DESCRIPTION_MAX } from '../files'

// Description: optional, trimmed, at most 500 characters (files.description check).
export const fileDescriptionSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(FILE_DESCRIPTION_MAX, `Use at most ${FILE_DESCRIPTION_MAX} characters.`),
)

/** Upload and edit form: description + group ('' = no group, shown as "General files", D25). */
export const fileFormSchema = v.object({
  description: fileDescriptionSchema,
  groupId: v.string(),
})

export type FileFormValues = v.InferInput<typeof fileFormSchema>

/** Columns written for the form values. */
export interface FileFormColumns {
  description: string
  group_id: string | null
}

export function fileFormToColumns(values: v.InferOutput<typeof fileFormSchema>): FileFormColumns {
  return {
    description: values.description,
    group_id: values.groupId || null,
  }
}

export const fileIdSchema = v.pipe(v.string(), v.uuid('Invalid file id.'))

/** Stable error codes of DELETE /api/files/:id (server/utils/delete-file.ts). */
export type FileDeleteError = 'not_authenticated' | 'file_not_found' | 'storage_delete_failed' | 'metadata_delete_failed'

/** Error code → message for the toast. */
export function fileDeleteErrorMessage(code: string | undefined): string {
  if (code === 'file_not_found') {
    return 'This file was already deleted.'
  }
  if (code === 'not_authenticated') {
    return 'Your session has expired. Please sign in again.'
  }
  return 'Could not delete the file. Please try again.'
}
