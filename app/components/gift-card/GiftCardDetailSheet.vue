<script setup lang="ts">
import { useEventListener, useMediaQuery } from '@vueuse/core'
import { toast } from 'vue-sonner'
import {
  CopyIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FileIcon,
  MinusIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
} from '@lucide/vue'
import {
  ACCESS_TYPE_LABELS,
  expiryLabel,
  formatBalance,
  giftCardFields,
} from '#shared/gift-cards'
import type { GiftCardSecrets } from '#shared/validation/gift-cards'
import type { GiftCardItem } from '~/composables/use-gift-cards'

// Detail sheet (GIFT-008, features/GIFT-CARDS.md §5): balance, expiry, type; **Show gift card** reveals the code/PIN
// (decrypted by the server on demand, D27), the attachment (signed URL created only now), the link and the
// instructions. Revealed data is dropped when the sheet closes or the app goes to the background.
const props = defineProps<{
  card: GiftCardItem | null
  today: string
  fetchSecrets: (id: string) => Promise<GiftCardSecrets | { error: string }>
}>()

const emit = defineEmits<{
  edit: []
  spend: []
  updateBalance: []
  delete: []
}>()

const open = defineModel<boolean>('open', { required: true })

const isDesktop = useMediaQuery('(min-width: 768px)')
const { signPath } = useFileUrl()

const revealed = ref(false)
const revealing = ref(false)
const revealError = ref('')
const secrets = ref<GiftCardSecrets | null>(null)
const attachmentUrl = ref<string | null>(null)
const imageFailed = ref(false)
const menuOpen = ref(false)

const fields = computed(() => (props.card ? giftCardFields(props.card.accessType) : null))
const expiry = computed(() => (props.card ? expiryLabel(props.card.expiresOn, props.today) : null))
const balance = computed(() => (props.card ? formatBalance(props.card.currentBalance, props.card.currency) : ''))
const updatedAgo = computed(() => {
  const at = props.card?.balanceUpdatedAt
  if (!at) {
    return null
  }
  const days = Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000)
  if (days <= 0) {
    return 'updated today'
  }
  return days === 1 ? 'updated yesterday' : `updated ${days} days ago`
})
const isImage = computed(() => props.card?.attachment?.mimeType.startsWith('image/') ?? false)
const nothingToShow = computed(() => {
  const card = props.card
  return Boolean(card && !card.attachment && !card.websiteUrl && !card.instructions && secrets.value && !secrets.value.code && !secrets.value.pin)
})

function hide() {
  revealed.value = false
  revealing.value = false
  revealError.value = ''
  secrets.value = null
  attachmentUrl.value = null
  imageFailed.value = false
}

watch([open, () => props.card?.id], () => {
  hide()
  menuOpen.value = false
})

// Leaving the app hides the code again (it may sit on a lock screen preview or app switcher).
if (import.meta.client) {
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hide()
    }
  })
}

async function reveal() {
  const card = props.card
  if (!card) {
    return
  }
  revealing.value = true
  revealError.value = ''
  const usesSecrets = giftCardFields(card.accessType).code || giftCardFields(card.accessType).pin
  const [secretResult, url] = await Promise.all([
    usesSecrets ? props.fetchSecrets(card.id) : Promise.resolve({ code: null, pin: null }),
    card.attachment ? signPath(card.attachment.path) : Promise.resolve(null),
  ])
  // Closed or switched meanwhile.
  if (props.card?.id !== card.id || !open.value) {
    return
  }
  revealing.value = false
  if ('error' in secretResult) {
    revealError.value = secretResult.error
    return
  }
  secrets.value = secretResult
  attachmentUrl.value = url
  if (card.attachment && !url) {
    revealError.value = 'Could not load the image. Please try again.'
  }
  revealed.value = true
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${what} copied`)
  } catch {
    toast.error('Could not copy. Select the text instead.')
  }
}

function action(name: 'edit' | 'spend' | 'updateBalance' | 'delete') {
  menuOpen.value = false
  if (name === 'edit') {
    emit('edit')
  } else if (name === 'spend') {
    emit('spend')
  } else if (name === 'updateBalance') {
    emit('updateBalance')
  } else {
    emit('delete')
  }
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" :title="props.card?.merchant ?? 'Gift card'" prevent-auto-focus>
    <div v-if="props.card && fields" class="space-y-4 pb-1">
      <div class="flex items-end justify-between gap-3">
        <div class="min-w-0">
          <p v-if="props.card.name" class="truncate text-sm text-muted-foreground" dir="auto">
            {{ props.card.name }}
          </p>
          <p class="text-2xl font-semibold tabular-nums" :class="{ 'text-muted-foreground': props.card.currentBalance === null }" data-testid="gift-card-balance">
            {{ balance }}
          </p>
          <p class="text-xs text-muted-foreground">
            {{ ACCESS_TYPE_LABELS[props.card.accessType] }}<template v-if="updatedAgo">
              · {{ updatedAgo }}
            </template>
          </p>
        </div>
        <p
          v-if="expiry"
          class="shrink-0 text-end text-xs"
          :class="{
            'text-muted-foreground': expiry.tone === 'later',
            'font-medium text-amber-600 dark:text-amber-400': expiry.tone === 'soon',
            'font-medium text-destructive': expiry.tone === 'expired',
          }"
        >
          {{ expiry.description }}
        </p>
      </div>

      <!-- Primary action -->
      <Button v-if="!revealed" type="button" class="h-12 w-full text-base" :disabled="revealing" @click="reveal">
        <EyeIcon class="size-5" />
        {{ revealing ? 'Loading…' : 'Show gift card' }}
      </Button>
      <p v-if="revealError" role="alert" class="text-sm text-destructive">
        {{ revealError }}
      </p>

      <section v-if="revealed" class="space-y-3" aria-label="Gift card details">
        <!-- Barcode cards: the image first, large on white so the till scanner reads it. -->
        <template v-if="fields.attachmentFirst && props.card.attachment && attachmentUrl">
          <img
            v-if="isImage && !imageFailed"
            :src="attachmentUrl"
            :alt="`${props.card.merchant} barcode`"
            class="max-h-[55dvh] w-full rounded-md bg-white object-contain p-2"
            @error="imageFailed = true"
          >
        </template>

        <div v-if="secrets?.code" class="rounded-md border border-foreground/15 p-3">
          <p class="text-xs text-muted-foreground">
            {{ fields.codeLabel }}
          </p>
          <div class="flex items-center gap-2">
            <p class="min-w-0 flex-1 font-mono text-xl font-semibold break-all select-all" dir="ltr" data-testid="gift-card-code">
              {{ secrets.code }}
            </p>
            <Button type="button" variant="ghost" size="icon" :aria-label="`Copy ${fields.codeLabel.toLowerCase()}`" @click="copy(secrets.code, fields.codeLabel)">
              <CopyIcon />
            </Button>
          </div>
        </div>
        <div v-if="secrets?.pin" class="rounded-md border border-foreground/15 p-3">
          <p class="text-xs text-muted-foreground">
            PIN
          </p>
          <div class="flex items-center gap-2">
            <p class="min-w-0 flex-1 font-mono text-xl font-semibold break-all select-all" dir="ltr" data-testid="gift-card-pin">
              {{ secrets.pin }}
            </p>
            <Button type="button" variant="ghost" size="icon" aria-label="Copy PIN" @click="copy(secrets.pin, 'PIN')">
              <CopyIcon />
            </Button>
          </div>
        </div>

        <template v-if="props.card.attachment && attachmentUrl">
          <img
            v-if="isImage && !imageFailed && !fields.attachmentFirst"
            :src="attachmentUrl"
            :alt="props.card.attachment.name"
            class="max-h-[55dvh] w-full rounded-md bg-white object-contain"
            @error="imageFailed = true"
          >
          <iframe
            v-else-if="props.card.attachment.mimeType === 'application/pdf' && isDesktop"
            :src="attachmentUrl"
            :title="props.card.attachment.name"
            class="h-[55dvh] w-full rounded-md border border-foreground/15"
          />
          <div
            v-else-if="!isImage || imageFailed"
            class="flex items-center gap-2 rounded-md bg-muted p-3 text-sm text-muted-foreground"
          >
            <FileIcon class="size-5 shrink-0" aria-hidden="true" />
            <!-- HEIC shows in Safari only; PDFs on phones open in the native viewer. -->
            <span class="min-w-0 flex-1 truncate" dir="auto">{{ props.card.attachment.name }}</span>
          </div>
          <Button as="a" :href="attachmentUrl" target="_blank" rel="noopener" variant="outline" class="w-full">
            <ExternalLinkIcon />
            Open {{ isImage ? 'image' : 'file' }}
          </Button>
        </template>

        <Button v-if="props.card.websiteUrl" as="a" :href="props.card.websiteUrl" target="_blank" rel="noopener noreferrer" variant="outline" class="w-full">
          <ExternalLinkIcon />
          <span class="min-w-0 truncate" dir="ltr">{{ props.card.websiteUrl.replace(/^https?:\/\//i, '') }}</span>
        </Button>

        <p v-if="props.card.instructions" class="rounded-md bg-muted p-3 text-sm whitespace-pre-line" dir="auto">
          {{ props.card.instructions }}
        </p>

        <p v-if="nothingToShow" class="text-sm text-muted-foreground">
          Nothing saved to show yet. Use Edit to add a code, image or link.
        </p>

        <Button type="button" variant="ghost" class="w-full" @click="hide">
          <EyeOffIcon />
          Hide
        </Button>
      </section>

      <div class="grid grid-cols-[1fr_1fr_auto] gap-2">
        <Button type="button" variant="outline" :disabled="props.card.currentBalance === null" @click="action('spend')">
          <MinusIcon />
          Spend
        </Button>
        <Button type="button" variant="outline" @click="action('updateBalance')">
          <RefreshCwIcon />
          Balance
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="More actions" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">
          <EllipsisIcon />
        </Button>
      </div>
      <p v-if="props.card.currentBalance === null" class="-mt-2 text-xs text-muted-foreground">
        Update the balance first to record spending.
      </p>
      <div v-if="menuOpen" class="flex gap-2">
        <Button type="button" variant="ghost" class="flex-1" @click="action('edit')">
          <PencilIcon />
          Edit
        </Button>
        <Button type="button" variant="ghost" class="flex-1 text-destructive hover:text-destructive" @click="action('delete')">
          <Trash2Icon />
          Delete
        </Button>
      </div>
    </div>
  </ResponsiveSheet>
</template>
