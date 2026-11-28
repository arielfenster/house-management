<script setup lang="ts">
import * as v from 'valibot'
import { KeyRoundIcon } from '@lucide/vue'
import {
  ACCESS_TYPE_LABELS,
  DEFAULT_CURRENCY,
  GIFT_CARD_ACCESS_TYPES,
  GIFT_CARD_ATTACHMENT_ACCEPT,
  GIFT_CARD_CODE_MAX,
  GIFT_CARD_CURRENCIES,
  GIFT_CARD_INSTRUCTIONS_MAX,
  GIFT_CARD_MERCHANT_MAX,
  GIFT_CARD_NAME_MAX,
  GIFT_CARD_PIN_MAX,
  checkAttachment,
  giftCardFields,
  minorToDecimal,
  toMinor,
} from '#shared/gift-cards'
import { fieldErrors } from '#shared/validation/auth'
import {
  giftCardFormSchema,
  giftCardFormToColumns,
  secretsForType,
  type GiftCardFormValues,
  type GiftCardSecrets,
} from '#shared/validation/gift-cards'
import type { AttachmentChange, GiftCardItem, SaveGiftCardInput, SaveGiftCardResult } from '~/composables/use-gift-cards'

// Create / edit (GIFT-007, features/GIFT-CARDS.md §5–6): fields adapt to the access type and hidden ones are
// cleared on save. Code and PIN are encrypted by the server (D27): when editing they stay hidden until "Change
// code / PIN" loads them. One attachment (image or PDF): pick, take a photo, replace or remove.
// Balance 0 when editing means "used up": the page deletes the card with undo (D29).
const props = defineProps<{
  /** null = create. */
  card: GiftCardItem | null
  create: (input: SaveGiftCardInput) => Promise<SaveGiftCardResult>
  update: (card: GiftCardItem, input: SaveGiftCardInput) => Promise<SaveGiftCardResult>
  fetchSecrets: (id: string) => Promise<GiftCardSecrets | { error: string }>
  /** The card as currently listed (after a create whose later step failed, edits continue on it). */
  findCard: (id: string) => GiftCardItem | null
}>()

const emit = defineEmits<{
  saved: [id: string]
  usedUp: [card: GiftCardItem]
}>()

const open = defineModel<boolean>('open', { required: true })

// Bound, not static: a literal `//` in a static attribute breaks vue-tsc's generated code (@vue/language-core 3.3).
const URL_PLACEHOLDER = 'https://'

function emptyForm(): GiftCardFormValues {
  return {
    merchant: '',
    name: '',
    accessType: 'code',
    balance: '',
    currency: DEFAULT_CURRENCY,
    expiresOn: '',
    websiteUrl: '',
    instructions: '',
  }
}

const values = reactive<GiftCardFormValues>(emptyForm())
const errors = ref<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)
const progress = ref<number | null>(null)

/** The card being edited: the prop, or the one a failed create already made. */
const editingId = ref<string | null>(null)
const editing = computed(() => (editingId.value ? props.findCard(editingId.value) : null))

// Code / PIN: 'shown' = inputs visible and sent on save; 'hidden' = untouched (edit mode until "Change").
const secretsState = ref<'hidden' | 'loading' | 'shown'>('shown')
const secrets = reactive({ code: '', pin: '' })
const secretsError = ref('')

// Attachment
const pickedFile = ref<File | null>(null)
const pickedMime = ref('')
const removeExisting = ref(false)
const fileError = ref('')
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const cameraInput = useTemplateRef<HTMLInputElement>('cameraInput')

const fields = computed(() => giftCardFields(values.accessType))
const showSecretFields = computed(() => fields.value.code || fields.value.pin)
const existingAttachment = computed(() => (removeExisting.value ? null : editing.value?.attachment ?? null))
const title = computed(() => (editing.value ? 'Edit gift card' : 'Add a gift card'))

const typeOptions = GIFT_CARD_ACCESS_TYPES.map(type => ({
  value: type,
  label: ACCESS_TYPE_LABELS[type],
}))
const currencyOptions = GIFT_CARD_CURRENCIES.map(currency => ({
  value: currency,
  label: currency,
}))

watch(open, (isOpen) => {
  if (!isOpen) {
    // Never keep a decrypted code around once the sheet is closed.
    secrets.code = ''
    secrets.pin = ''
    return
  }
  const card = props.card
  editingId.value = card?.id ?? null
  Object.assign(values, card
    ? {
        merchant: card.merchant,
        name: card.name ?? '',
        accessType: card.accessType,
        balance: card.currentBalance === null ? '' : minorToDecimal(toMinor(card.currentBalance)),
        currency: GIFT_CARD_CURRENCIES.find(c => c === card.currency) ?? DEFAULT_CURRENCY,
        expiresOn: card.expiresOn ?? '',
        websiteUrl: card.websiteUrl ?? '',
        instructions: card.instructions ?? '',
      }
    : emptyForm())
  secretsState.value = card ? 'hidden' : 'shown'
  secrets.code = ''
  secrets.pin = ''
  secretsError.value = ''
  pickedFile.value = null
  pickedMime.value = ''
  removeExisting.value = false
  fileError.value = ''
  errors.value = {}
  formError.value = ''
  progress.value = null
})

async function revealSecrets() {
  if (!editingId.value) {
    secretsState.value = 'shown'
    return
  }
  secretsState.value = 'loading'
  secretsError.value = ''
  const result = await props.fetchSecrets(editingId.value)
  if ('error' in result) {
    secretsState.value = 'hidden'
    secretsError.value = result.error
    return
  }
  secrets.code = result.code ?? ''
  secrets.pin = result.pin ?? ''
  secretsState.value = 'shown'
}

function onPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  // Reset so picking the same file again still fires `change`.
  input.value = ''
  if (!picked) {
    return
  }
  const check = checkAttachment(picked)
  if (!check.ok) {
    fileError.value = check.error
    return
  }
  fileError.value = ''
  pickedFile.value = picked
  pickedMime.value = check.mimeType
}

function clearAttachment() {
  if (pickedFile.value) {
    pickedFile.value = null
    return
  }
  removeExisting.value = true
}

async function submit() {
  formError.value = ''
  const parsed = v.safeParse(giftCardFormSchema, values)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.issues)
    return
  }
  errors.value = {}
  const card = editing.value

  if (parsed.output.balance === 0) {
    if (card) {
      // Used up (D29): the page deletes it with an undo toast.
      open.value = false
      emit('usedUp', card)
      return
    }
    errors.value = { balance: 'Enter a balance above 0, or leave it empty if you don\'t know it.' }
    return
  }

  const attachment: AttachmentChange = pickedFile.value
    ? { kind: 'replace', file: pickedFile.value, mimeType: pickedMime.value }
    : removeExisting.value && card?.attachment
      ? { kind: 'remove' }
      : { kind: 'keep' }

  const input: SaveGiftCardInput = {
    columns: giftCardFormToColumns(parsed.output),
    secrets: secretsForType(values.accessType, secretsState.value === 'shown' ? { code: secrets.code, pin: secrets.pin } : {}),
    attachment,
    onProgress: (fraction) => {
      progress.value = fraction
    },
  }

  saving.value = true
  progress.value = null
  const result = card ? await props.update(card, input) : await props.create(input)
  saving.value = false
  progress.value = null
  if (result.id) {
    // The row exists now: a retry saves the rest as an edit, without creating a second card.
    editingId.value = result.id
  }
  if (result.error) {
    // The picked file and the code/PIN stay in the form, so "Try again" resends what did not save.
    formError.value = result.error
    return
  }
  open.value = false
  emit('saved', result.id ?? '')
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" :title="title" :prevent-auto-focus="Boolean(props.card)">
    <form class="space-y-4 pb-1" novalidate @submit.prevent="submit">
      <input ref="fileInput" type="file" class="hidden" :accept="GIFT_CARD_ATTACHMENT_ACCEPT" @change="onPicked">
      <!-- capture: opens the rear camera on phones; desktop browsers fall back to a file picker. -->
      <input ref="cameraInput" type="file" class="hidden" accept="image/*" capture="environment" @change="onPicked">

      <FormSelect id="gift-card-type" v-model="values.accessType" label="Type" :options="typeOptions" />

      <FormField
        id="gift-card-merchant"
        v-model="values.merchant"
        label="Merchant"
        placeholder="e.g. Shufersal"
        :maxlength="GIFT_CARD_MERCHANT_MAX"
        :error="errors.merchant"
        :autofocus="!props.card"
      />

      <!-- Barcode cards: the image comes first (it is what the cashier scans). -->
      <div v-if="fields.attachmentFirst" class="space-y-2">
        <p class="text-sm font-medium">
          Barcode image
        </p>
        <GiftCardAttachmentField
          :picked="pickedFile"
          :existing="existingAttachment"
          :disabled="saving"
          @choose="fileInput?.click()"
          @camera="cameraInput?.click()"
          @clear="clearAttachment"
        />
        <p v-if="fileError" role="alert" class="text-xs text-destructive">
          {{ fileError }}
        </p>
      </div>

      <FormField
        id="gift-card-name"
        v-model="values.name"
        label="Name (optional)"
        placeholder="e.g. Birthday voucher"
        :maxlength="GIFT_CARD_NAME_MAX"
        :error="errors.name"
      />

      <div class="grid grid-cols-[1fr_6rem] gap-2">
        <FormField
          id="gift-card-balance"
          v-model="values.balance"
          label="Balance"
          inputmode="decimal"
          placeholder="Unknown"
          dir="ltr"
          :error="errors.balance"
        />
        <FormSelect id="gift-card-currency" v-model="values.currency" label="Currency" :options="currencyOptions" />
      </div>

      <FormField
        id="gift-card-expires"
        v-model="values.expiresOn"
        label="Expires (optional)"
        type="date"
        dir="ltr"
        :error="errors.expiresOn"
      />

      <template v-if="showSecretFields">
        <div v-if="secretsState !== 'shown'" class="space-y-1">
          <Button type="button" variant="outline" class="w-full" :disabled="secretsState === 'loading'" @click="revealSecrets">
            <KeyRoundIcon />
            {{ secretsState === 'loading' ? 'Loading…' : `Change ${fields.code ? fields.codeLabel.toLowerCase() : 'code'}${fields.pin ? ' / PIN' : ''}` }}
          </Button>
          <p v-if="secretsError" role="alert" class="text-xs text-destructive">
            {{ secretsError }}
          </p>
        </div>
        <template v-else>
          <FormField
            v-if="fields.code"
            id="gift-card-code"
            v-model="secrets.code"
            :label="`${fields.codeLabel} (optional)`"
            :maxlength="GIFT_CARD_CODE_MAX"
            autocomplete="off"
            spellcheck="false"
            autocapitalize="characters"
            dir="ltr"
          />
          <FormField
            v-if="fields.pin"
            id="gift-card-pin"
            v-model="secrets.pin"
            label="PIN (optional)"
            :maxlength="GIFT_CARD_PIN_MAX"
            autocomplete="off"
            spellcheck="false"
            dir="ltr"
          />
        </template>
      </template>

      <FormField
        id="gift-card-url"
        v-model="values.websiteUrl"
        label="Website or app link (optional)"
        type="url"
        inputmode="url"
        :placeholder="URL_PLACEHOLDER"
        dir="ltr"
        :error="errors.websiteUrl"
      />

      <FormTextarea
        id="gift-card-instructions"
        v-model="values.instructions"
        label="Instructions (optional)"
        placeholder="Where and how to use it"
        :maxlength="GIFT_CARD_INSTRUCTIONS_MAX"
        :rows="2"
        :error="errors.instructions"
      />

      <div v-if="!fields.attachmentFirst" class="space-y-2">
        <p class="text-sm font-medium">
          Image or PDF (optional)
        </p>
        <GiftCardAttachmentField
          :picked="pickedFile"
          :existing="existingAttachment"
          :disabled="saving"
          @choose="fileInput?.click()"
          @camera="cameraInput?.click()"
          @clear="clearAttachment"
        />
        <p v-if="fileError" role="alert" class="text-xs text-destructive">
          {{ fileError }}
        </p>
      </div>

      <p v-if="fields.hint" class="text-xs text-muted-foreground">
        {{ fields.hint }}
      </p>

      <div v-if="saving && progress !== null" class="space-y-1" aria-live="polite">
        <div
          class="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Upload progress"
          :aria-valuenow="Math.round(progress * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="h-full bg-primary transition-[width]" :style="{ width: `${Math.round(progress * 100)}%` }" />
        </div>
        <p class="text-xs text-muted-foreground">
          {{ progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : 'Saving…' }}
        </p>
      </div>

      <p v-if="formError" role="alert" class="text-sm text-destructive">
        {{ formError }}
      </p>

      <Button type="submit" class="w-full" :disabled="saving">
        {{ saving ? 'Saving…' : formError ? 'Try again' : 'Save' }}
      </Button>
    </form>
  </ResponsiveSheet>
</template>
