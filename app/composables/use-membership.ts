interface MembershipState {
  userId: string
  householdId: string | null
}

/**
 * The signed-in user's household membership, cached per user for routing decisions.
 * Routing only: authorization is always enforced by RLS.
 * Offline (PWA-007, D37): when the network is unreachable, the household saved on this device for the same user
 * (by the auth middleware) is used, so the app can start without signal.
 */
export function useMembership() {
  const supabase = useSupabaseClient()
  const state = useState<MembershipState | null>('membership', () => null)

  async function load(userId: string): Promise<string | null> {
    if (state.value?.userId === userId) {
      return state.value.householdId
    }
    const result = await supabase
      .from('household_members')
      .select('household_id')
      .eq('user_id', userId)
      .maybeSingle()
    if (result.error) {
      const saved = import.meta.client && isNetworkFailure(result) ? readOfflineIdentity() : null
      if (saved?.userId === userId) {
        state.value = {
          userId,
          householdId: saved.householdId,
        }
        return saved.householdId
      }
      throw createError({ statusCode: 500, statusMessage: 'Could not load your household.' })
    }
    state.value = {
      userId,
      householdId: result.data?.household_id ?? null,
    }
    return state.value.householdId
  }

  /** Call after creating/joining/leaving a household so the next navigation re-checks. */
  function reset() {
    state.value = null
  }

  return {
    membership: readonly(state),
    load,
    reset,
  }
}
