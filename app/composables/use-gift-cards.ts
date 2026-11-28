import { useEventListener } from '@vueuse/core'
import { toast } from 'vue-sonner'
import { localToday } from '#shared/recurrence'
import { attachmentPathFor, formatMoney, toMinor, type GiftCardAccessType } from '#shared/gift-cards'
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

const UNDO_TOAST_MS = 8000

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

  // Deletes (manual, used up by spending, balance set to 0) wait for the undo window; their rows stay hidden
  // meanwhile, even across refreshes (same pattern as file delete, FILES-008).
  const pendingDeletes = new Map<string, { timer: ReturnType<typeof setTimeout>, run: () => Promise<void> }>()
  const hiddenIds = ref(new Set<string>())
  const cards = computed(() => data.value.filter(c => !hiddenIds.value.has(c.id)))

  function hideCard(id: string) {
    hiddenIds.value = new Set([...hiddenIds.value, id])
  }

  function unhide(id: string) {
    const next = new Set(hiddenIds.value)
    next.delete(id)
    hiddenIds.value = next
  }

  function flushDeletes() {
    for (const [id, pending] of pendingDeletes) {
      clearTimeout(pending.timer)
      pendingDeletes.delete(id)
      void pending.run()
    }
  }

  if (import.meta.client) {
    useEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void refresh()
      } else {
        // Leaving the app ends the undo window: send now rather than risk the request never being sent.
        flushDeletes()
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

  /** Hides the card now and runs `run` when the undo toast ends (or the app is backgrounded). */
  function deleteWithUndo(card: GiftCardItem, message: string, run: () => Promise<void>) {
    hideCard(card.id)
    const wrapped = async () => {
      pendingDeletes.delete(card.id)
      await run()
      unhide(card.id)
    }
    pendingDeletes.set(card.id, {
      timer: setTimeout(() => void wrapped(), UNDO_TOAST_MS),
      run: wrapped,
    })
    toast(message, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          const pending = pendingDeletes.get(card.id)
          if (pending) {
            clearTimeout(pending.timer)
            pendingDeletes.delete(card.id)
          }
          unhide(card.id)
        },
      },
    })
  }

  /** DELETE /api/gift-cards/:id (row, then attachment). */
  async function sendDelete(card: GiftCardItem) {
    try {
      await $fetch(API_ROUTES.giftCard(card.id), { method: 'DELETE' })
      replace(card.id, null)
    } catch (err) {
      const code = apiErrorCode(err)
      if (code === 'gift_card_not_found') {
        replace(card.id, null)
        return
      }
      toast.error(giftCardErrorMessage(code ?? 'delete_failed'))
    }
  }

  /** Manual delete, with undo (GIFT-009). */
  function deleteCard(card: GiftCardItem) {
    deleteWithUndo(card, `Deleted “${card.merchant}”`, () => sendDelete(card))
  }

  /** Balance updated to 0 = used up (D29): delete with undo. */
  function useUpCard(card: GiftCardItem) {
    deleteWithUndo(card, `“${card.merchant}” used up and deleted`, () => sendDelete(card))
  }

  /** POST /api/gift-cards/:id/spend → the remaining balance, or an error message. */
  async function sendSpend(card: GiftCardItem, amountMinor: number): Promise<{ remaining: number, deleted: boolean } | { error: string, code?: string }> {
    try {
      return await $fetch<{ remaining: number, deleted: boolean }>(API_ROUTES.giftCardSpend(card.id), {
        method: 'POST',
        body: { amount: (amountMinor / 100).toFixed(2) },
      })
    } catch (err) {
      const code = apiErrorCode(err)
      return {
        error: giftCardErrorMessage(code),
        code,
      }
    }
  }

  /**
   * Record spending (GIFT-009, D28). The exact balance uses the card up: it is hidden at once and the request is
   * sent when the undo window ends. Otherwise the spend is sent now and Undo restores the previous balance, but
   * only if nobody changed it since (conditional update). Resolves to an error message, or null.
   */
  async function spendCard(card: GiftCardItem, amountMinor: number): Promise<string | null> {
    const balanceMinor = card.currentBalance === null ? null : toMinor(card.currentBalance)
    if (balanceMinor !== null && amountMinor === balanceMinor) {
      deleteWithUndo(card, `${formatMoney(amountMinor, card.currency)} spent · “${card.merchant}” used up and deleted`, async () => {
        const result = await sendSpend(card, amountMinor)
        if ('error' in result) {
          if (result.code === 'gift_card_not_found') {
            replace(card.id, null)
            return
          }
          toast.error(result.error)
          await refresh()
          return
        }
        if (result.deleted) {
          replace(card.id, null)
        } else {
          // Someone topped it up meanwhile: the spend still applied.
          await refresh()
        }
      })
      return null
    }

    const result = await sendSpend(card, amountMinor)
    if ('error' in result) {
      await refresh()
      return result.error
    }
    if (result.deleted) {
      replace(card.id, null)
      toast(`${formatMoney(amountMinor, card.currency)} spent · “${card.merchant}” used up and deleted`)
      return null
    }
    const previous = card.currentBalance
    replace(card.id, {
      ...card,
      currentBalance: result.remaining,
      balanceUpdatedAt: new Date().toISOString(),
    })
    toast(`${formatMoney(amountMinor, card.currency)} spent · ${formatMoney(toMinor(result.remaining), card.currency)} left`, {
      duration: UNDO_TOAST_MS,
      action: {
        label: 'Undo',
        onClick: () => void undoSpend(card.id, result.remaining, previous),
      },
    })
    return null
  }

  async function undoSpend(id: string, expected: number, previous: number | null) {
    const { data: rows, error: undoError } = await supabase
      .from('gift_cards')
      .update({ current_balance: previous })
      .eq('id', id)
      .eq('current_balance', expected)
      .select(GIFT_CARD_COLUMNS)
    const row = rows?.[0]
    if (undoError || !row) {
      toast.error('The balance changed meanwhile, so the spend was not undone.')
      await refresh()
      return
    }
    replace(row.id, toGiftCardItem(row))
  }

  /**
   * Update balance (GIFT-009): replace it with the latest known value (null = unknown). 0 means used up and
   * deletes the card with undo (D29). Resolves to an error message, or null.
   */
  async function setBalance(card: GiftCardItem, balanceMinor: number | null): Promise<string | null> {
    if (balanceMinor === 0) {
      useUpCard(card)
      return null
    }
    const { data: row, error: updateError } = await supabase
      .from('gift_cards')
      .update({ current_balance: balanceMinor === null ? null : balanceMinor / 100 })
      .eq('id', card.id)
      .select(GIFT_CARD_COLUMNS)
      .maybeSingle()
    if (updateError || !row) {
      await refresh()
      return updateError ? 'Could not save the balance. Please try again.' : giftCardErrorMessage('gift_card_not_found')
    }
    replace(row.id, toGiftCardItem(row))
    return null
  }

  return {
    data: cards,
    pending,
    error,
    refresh,
    householdId,
    today,
    replace,
    spendCard,
    setBalance,
    deleteCard,
    useUpCard,
    createCard,
    updateCard,
    fetchSecrets,
  }
}
