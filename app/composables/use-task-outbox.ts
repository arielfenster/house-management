import { API_ROUTES } from '#shared/routes'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/types/database.types'
import { classifyCompletion, completionSyncSummary, isOwnCompletion, taskOutboxSchema, type TaskCompletionOp } from '#shared/task-outbox'

/** After a 409: did an earlier attempt of this completion already reach the server (response lost)? */
async function alreadyCompletedByMe(supabase: SupabaseClient<Database>, op: TaskCompletionOp): Promise<boolean> {
  const { data: session } = await supabase.auth.getSession()
  const userId = session.session?.user.id
  if (!userId) {
    return false
  }
  const { data } = await supabase
    .from('task_completions')
    .select('completed_by, due_date_at_completion, completed_at')
    .eq('task_id', op.taskId)
    .order('completed_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return isOwnCompletion(data
    ? {
        completedBy: data.completed_by,
        dueDateAtCompletion: data.due_date_at_completion,
        completedAt: data.completed_at,
      }
    : null, op, userId)
}

/** Task completions made offline, sent in order through the usual completion route when back online (PWA-008, D37). */
export const useTaskOutbox = defineOutbox<TaskCompletionOp>({
  name: 'task-completions',
  schema: taskOutboxSchema,
  run: async (supabase, op) => {
    try {
      await $fetch(API_ROUTES.completeTask(op.taskId), {
        method: 'POST',
        body: { expectedDueDate: op.expectedDueDate },
      })
      return 'done'
    } catch (err) {
      // No response at all (network failure) leaves `response` undefined.
      const status = (err as { response?: { status?: number } }).response?.status
      if (status === 409 && await alreadyCompletedByMe(supabase, op)) {
        return 'done'
      }
      return classifyCompletion(status, op.oneTime === true)
    }
  },
  summary: completionSyncSummary,
})
