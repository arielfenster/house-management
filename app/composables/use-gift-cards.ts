import { useEventListener } from '@vueuse/core'
import { localToday } from '#shared/recurrence'
import type { GiftCardAccessType } from '#shared/gift-cards'

/** A row of the gift card list. Never holds the code or PIN (those come from the secrets route, D27). */
export interface GiftCardItem {
  id: string
  merchant: string
  name: string | null
  accessType: GiftCardAccessType
  /** numeric(12,2) as a number; null = unknown. Never used for arithmetic (shared/gift-cards.ts works in minor units). */
  currentBalance: number | null
  currency: string
  balanceUpdatedAt: string | null
  expiresOn: string | null
  websiteUrl: string | null
  instructions: string | null
  attachment: GiftCardAttachment | null
  createdBy: string | null
  createdAt: string
}

export interface GiftCardAttachment {
  path: string
  name: string
  mimeType: string
  sizeBytes: number
}

/** Explicit column list: the list never selects code_secret / pin_secret. */
export const GIFT_CARD_COLUMNS = 'id, merchant, name, access_type, current_balance, currency, balance_updated_at, expires_on, website_url, instructions, attachment_path, attachment_name, attachment_mime, attachment_size, created_by, created_at'

export interface GiftCardRow {
  id: string
  merchant: string
  name: string | null
  access_type: string
  current_balance: number | null
  currency: string
  balance_updated_at: string | null
  expires_on: string | null
  website_url: string | null
  instructions: string | null
  attachment_path: string | null
  attachment_name: string | null
  attachment_mime: string | null
  attachment_size: number | null
  created_by: string | null
  created_at: string
}

export function toGiftCardItem(row: GiftCardRow): GiftCardItem {
  return {
    id: row.id,
    merchant: row.merchant,
    name: row.name,
    accessType: row.access_type as GiftCardAccessType,
    currentBalance: row.current_balance,
    currency: row.currency,
    balanceUpdatedAt: row.balance_updated_at,
    expiresOn: row.expires_on,
    websiteUrl: row.website_url,
    instructions: row.instructions,
    attachment: row.attachment_path && row.attachment_name && row.attachment_mime && row.attachment_size !== null
      ? {
          path: row.attachment_path,
          name: row.attachment_name,
          mimeType: row.attachment_mime,
          sizeBytes: row.attachment_size,
        }
      : null,
    createdBy: row.created_by,
    createdAt: row.created_at,
  }
}

/**
 * The household's gift cards (features/GIFT-CARDS.md). All cards are loaded (small list); search, filters and
 * sort run in the browser (shared/gift-cards.ts). Refetched when the app comes back to the foreground, since the
 * other member may have spent or added cards (no realtime). Reads and writes run as the user (RLS).
 */
export function useGiftCards() {
  const supabase = useSupabaseClient()
  const { membership } = useMembership()
  const householdId = computed(() => membership.value?.householdId ?? null)
  const { data: household } = useCurrentHousehold()
  const timezone = computed(() => household.value?.timezone ?? 'UTC')
  const today = computed(() => localToday(timezone.value))

  const { data, pending, error, refresh } = useAsyncData(
    'gift-cards',
    async (): Promise<GiftCardItem[]> => {
      if (!householdId.value) {
        return []
      }
      const { data: rows, error: queryError } = await supabase
        .from('gift_cards')
        .select(GIFT_CARD_COLUMNS)
        .eq('household_id', householdId.value)
      if (queryError) {
        throw createError({ statusCode: 500, statusMessage: 'Could not load gift cards.' })
      }
      return rows.map(toGiftCardItem)
    },
    {
      watch: [householdId],
      default: () => [],
    },
  )

  if (import.meta.client) {
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void refresh()
      }
    })
  }

  return {
    data,
    pending,
    error,
    refresh,
    householdId,
    today,
  }
}
