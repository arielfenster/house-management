/** The signed-in user's reminder defaults (profiles row, features/NOTIFICATIONS.md §5). */
export interface ReminderSettings {
  reminderDaysBefore: number
  reminderHour: number
  notificationsEnabled: boolean
  /** Daily reminders while a task is overdue (D43). */
  overdueRemindersEnabled: boolean
}

/** Reads and saves the user's reminder defaults (own profile row; RLS: self). Saves are optimistic. */
export function useReminderSettings() {
  const supabase = useSupabaseClient()
  const user = useSupabaseUser()
  const userId = computed(() => user.value?.sub ?? null)

  const { data, pending, error, refresh } = useAsyncData(
    'reminder-settings',
    async (): Promise<ReminderSettings | null> => {
      if (!userId.value) {
        return null
      }
      const { data: row, error: queryError } = await supabase
        .from('profiles')
        .select('reminder_days_before, reminder_hour, notifications_enabled, overdue_reminders_enabled')
        .eq('id', userId.value)
        .single()
      if (queryError) {
        throw createError({ statusCode: 500, statusMessage: 'Could not load reminder settings.' })
      }
      return {
        reminderDaysBefore: row.reminder_days_before,
        reminderHour: row.reminder_hour,
        notificationsEnabled: row.notifications_enabled,
        overdueRemindersEnabled: row.overdue_reminders_enabled,
      }
    },
    { watch: [userId] },
  )

  /** Saves one or more settings; rolls back and resolves to an error message on failure. */
  async function save(next: Partial<ReminderSettings>): Promise<string | null> {
    const previous = data.value
    if (!previous || !userId.value) {
      return 'Could not save. Please try again.'
    }
    data.value = { ...previous, ...next }
    // Only the changed columns: two quick changes (days, then hour) must not overwrite each other if their
    // requests land out of order.
    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        reminder_days_before: next.reminderDaysBefore,
        reminder_hour: next.reminderHour,
        notifications_enabled: next.notificationsEnabled,
        overdue_reminders_enabled: next.overdueRemindersEnabled,
      })
      .eq('id', userId.value)
    if (updateError) {
      data.value = previous
      return 'Could not save. Please try again.'
    }
    return null
  }

  return {
    settings: data,
    pending,
    error,
    refresh,
    save,
    userId,
  }
}
