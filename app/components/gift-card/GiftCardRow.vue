<script setup lang="ts">
import { ACCESS_TYPE_CHIP_LABELS, expiryLabel, formatBalance } from '#shared/gift-cards'
import type { GiftCardItem } from '~/composables/use-gift-cards'

// Compact row (features/GIFT-CARDS.md §6): merchant (custom name below), balance or "Unknown" and expiry on the
// end side. No codes, PINs or attachment thumbnails in the list.
// Layout (D38, FB-002): both columns are top-aligned, so the balance is always level with the merchant even when there
// is no expiry line; merchant and type are right-aligned next to the balance (physical right, whatever the text's
// direction), with a wider gap so they don't run into it.
const props = defineProps<{
  card: GiftCardItem
  today: string
}>()

const emit = defineEmits<{
  open: []
}>()

const expiry = computed(() => expiryLabel(props.card.expiresOn, props.today))
const balance = computed(() => formatBalance(props.card.currentBalance, props.card.currency))
</script>

<template>
  <li class="border-b border-foreground/10 last:border-b-0">
    <button
      type="button"
      class="flex min-h-14 w-full items-start gap-6 px-4 py-2.5 text-right hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      @click="emit('open')"
    >
      <span class="min-w-0 flex-1">
        <span class="block truncate text-right text-sm font-medium" dir="auto">{{ props.card.merchant }}</span>
        <span class="mt-0.5 flex min-w-0 justify-end gap-1 text-xs text-muted-foreground">
          <span v-if="props.card.name" class="min-w-0 truncate" dir="auto">{{ props.card.name }}</span>
          <span v-if="props.card.name" aria-hidden="true">·</span>
          <span class="shrink-0">{{ ACCESS_TYPE_CHIP_LABELS[props.card.accessType] }}</span>
        </span>
      </span>
      <span class="flex shrink-0 flex-col items-end gap-0.5">
        <span class="text-sm tabular-nums" :class="props.card.currentBalance === null ? 'text-muted-foreground' : 'font-medium'">
          {{ balance }}
        </span>
        <span
          v-if="expiry"
          class="text-xs"
          :class="{
            'text-muted-foreground': expiry.tone === 'later',
            'font-medium text-amber-600 dark:text-amber-400': expiry.tone === 'soon',
            'font-medium text-destructive': expiry.tone === 'expired',
          }"
          :title="expiry.description"
        >
          {{ expiry.text }}
          <span class="sr-only">({{ expiry.description }})</span>
        </span>
      </span>
    </button>
  </li>
</template>
