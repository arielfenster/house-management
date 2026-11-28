import { useEventListener } from '@vueuse/core'
import { localToday } from '#shared/recurrence'
import { attachmentPathFor, type GiftCardAccessType } from '#shared/gift-cards'
import { API_ROUTES } from '#shared/routes'
import {
  giftCardErrorMessage,
  type GiftCardFormColumns,
  type GiftCardSecrets,
  type GiftCardSecretsBody,
} from '#shared/validation/gift-cards'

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

/** What to do with the attachment when saving the form. */
export type AttachmentChange
  = | { kind: 'keep' }
    | { kind: 'remove' }
    | { kind: 'replace', file: File, mimeType: string }

export interface SaveGiftCardInput {
  columns: GiftCardFormColumns
  /** Code/PIN to send (already cleared for fields the type hides); empty object = leave unchanged. */
  secrets: GiftCardSecretsBody
  attachment: AttachmentChange
  onProgress?: (fraction: number) => void
}

export interface SaveGiftCardResult {
  /** Error message, or null when everything was saved. */
  error: string | null
  /** The card's id once its row exists (a create whose code/attachment step failed is retried as an edit). */
  id: string | null
}

/** Error code from a failed $fetch to our API (statusMessage carries the stable code). */
export function apiErrorCode(error: unknown): string | undefined {
  const e = error as { data?: { statusMessage?: string }, statusMessage?: string } | null
  return e?.data?.statusMessage ?? e?.statusMessage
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

  const { uploadObject, removeObject } = useStorageUpload()

  /** Puts a fresh row into the local list (or removes it with null). */
  function replace(id: string, next: GiftCardItem | null) {
    const rest = data.value.filter(c => c.id !== id)
    data.value = next ? [...rest, next] : rest
  }

  /** Code/PIN, then the attachment (features/GIFT-CARDS.md §10: the row is kept when a later step fails). */
  async function saveSecretsAndAttachment(card: GiftCardItem, input: SaveGiftCardInput): Promise<string | null> {
    if (Object.keys(input.secrets).length) {
      try {
        await $fetch(API_ROUTES.giftCardSecrets(card.id), {
          method: 'PUT',
          body: input.secrets,
        })
      } catch (err) {
        return `The card was saved, but not its code/PIN: ${giftCardErrorMessage(apiErrorCode(err))}`
      }
    }

    const change = input.attachment
    if (change.kind === 'keep') {
      return null
    }
    const oldPath = card.attachment?.path ?? null
    let columns: Pick<GiftCardRow, 'attachment_path' | 'attachment_name' | 'attachment_mime' | 'attachment_size'>
    if (change.kind === 'replace') {
      // A fresh object name per upload: a replace never overwrites (no update policy on storage objects).
      const path = attachmentPathFor(householdId.value ?? '', card.id, crypto.randomUUID(), change.mimeType)
      const uploadError = await uploadObject({
        path,
        file: change.file,
        mimeType: change.mimeType,
        onProgress: input.onProgress,
      })
      if (uploadError) {
        return uploadError
      }
      columns = {
        attachment_path: path,
        attachment_name: change.file.name.trim().slice(0, 255) || 'attachment',
        attachment_mime: change.mimeType,
        attachment_size: change.file.size,
      }
    } else {
      columns = {
        attachment_path: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
      }
    }
    const { data: row, error: updateError } = await supabase
      .from('gift_cards')
      .update(columns)
      .eq('id', card.id)
      .select(GIFT_CARD_COLUMNS)
      .maybeSingle()
    if (updateError || !row) {
      if (columns.attachment_path) {
        await removeObject(columns.attachment_path)
      }
      return 'The card was saved, but not its image. Please try again.'
    }
    replace(row.id, toGiftCardItem(row))
    // The row no longer points at the old object (best-effort cleanup; an orphan is harmless, D26).
    if (oldPath) {
      await removeObject(oldPath)
    }
    return null
  }

  /** Creates a card (GIFT-007). A zero balance is not allowed here (it would mean "used up"). */
  async function createCard(input: SaveGiftCardInput): Promise<SaveGiftCardResult> {
    if (!householdId.value) {
      return {
        error: 'Could not save. Please try again.',
        id: null,
      }
    }
    const { data: row, error: insertError } = await supabase
      .from('gift_cards')
      .insert({
        id: crypto.randomUUID(),
        household_id: householdId.value,
        ...input.columns,
      })
      .select(GIFT_CARD_COLUMNS)
      .single()
    if (insertError || !row) {
      return {
        error: 'Could not save the gift card. Please try again.',
        id: null,
      }
    }
    const card = toGiftCardItem(row)
    replace(card.id, card)
    return {
      error: await saveSecretsAndAttachment(card, input),
      id: card.id,
    }
  }

  /** Saves the edit form (GIFT-007). */
  async function updateCard(card: GiftCardItem, input: SaveGiftCardInput): Promise<SaveGiftCardResult> {
    const { data: row, error: updateError } = await supabase
      .from('gift_cards')
      .update(input.columns)
      .eq('id', card.id)
      .select(GIFT_CARD_COLUMNS)
      .maybeSingle()
    if (updateError || !row) {
      await refresh()
      return {
        error: row === null && !updateError ? giftCardErrorMessage('gift_card_not_found') : 'Could not save the gift card. Please try again.',
        id: card.id,
      }
    }
    const saved = toGiftCardItem(row)
    replace(saved.id, saved)
    return {
      error: await saveSecretsAndAttachment(saved, input),
      id: saved.id,
    }
  }

  /** Decrypted code and PIN (Show gift card, edit), or an error message. Never kept in the list. */
  async function fetchSecrets(id: string): Promise<GiftCardSecrets | { error: string }> {
    try {
      return await $fetch<GiftCardSecrets>(API_ROUTES.giftCardSecrets(id))
    } catch (err) {
      return {
        error: giftCardErrorMessage(apiErrorCode(err)),
      }
    }
  }

  return {
    data,
    pending,
    error,
    refresh,
    householdId,
    today,
    replace,
    createCard,
    updateCard,
    fetchSecrets,
  }
}
