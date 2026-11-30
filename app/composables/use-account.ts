import { toast } from 'vue-sonner'

/**
 * The signed-in member's own account data shown in the account sheet. FB-007: their display name, changed in
 * `profiles` (RLS: own row only; column grant on display_name). Members' lists reload so the new name shows everywhere.
 * FB-008: the household's name (RLS: any member; column grant on name); the household reloads (sheet title, sidebar).
 */
export function useAccount() {
  const supabase = useSupabaseClient()
  const { membership } = useMembership()
  const { data: members, refresh: refreshMembers } = useHouseholdMembers()
  const { refresh: refreshHousehold } = useCurrentHousehold()
  const userId = computed(() => membership.value?.userId ?? null)

  const displayName = computed(() => members.value.find(m => m.id === userId.value)?.displayName ?? '')

  /** Saves a cleaned name; resolves to an error message, or null. */
  async function renameMe(name: string): Promise<string | null> {
    if (!userId.value) {
      return 'Could not save your name. Please try again.'
    }
    const { error } = await supabase.from('profiles').update({ display_name: name }).eq('id', userId.value)
    if (error) {
      return 'Could not save your name. Please try again.'
    }
    await refreshMembers()
    toast.success('Your name was saved.')
    return null
  }

  /** Renames the member's household; resolves to an error message, or null. */
  async function renameHousehold(name: string): Promise<string | null> {
    const householdId = membership.value?.householdId
    if (!householdId) {
      return 'Could not rename the household. Please try again.'
    }
    const { data, error } = await supabase.from('households').update({ name }).eq('id', householdId).select('id')
    if (error || !data.length) {
      return 'Could not rename the household. Please try again.'
    }
    await refreshHousehold()
    toast.success('Household renamed.')
    return null
  }

  return {
    displayName,
    renameMe,
    renameHousehold,
  }
}
