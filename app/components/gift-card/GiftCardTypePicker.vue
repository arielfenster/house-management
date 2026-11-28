<script setup lang="ts">
import { CreditCardIcon, KeyRoundIcon, QrCodeIcon, TicketIcon, UserRoundIcon } from '@lucide/vue'
import type { Component } from 'vue'
import {
  ACCESS_TYPE_DESCRIPTIONS,
  ACCESS_TYPE_LABELS,
  GIFT_CARD_ACCESS_TYPES,
  type GiftCardAccessType,
} from '#shared/gift-cards'

// Access type in the create/edit form: a radio list where every type explains itself in one line
// ("Account: already added to a store account or app…"), so the choice is clear months later.
// Native radios: arrow keys move the choice, and each option's text is its accessible name.
const model = defineModel<GiftCardAccessType>({ required: true })

const ICONS: Record<GiftCardAccessType, Component> = {
  code: KeyRoundIcon,
  barcode: QrCodeIcon,
  account: UserRoundIcon,
  prepaid: CreditCardIcon,
  other: TicketIcon,
}
</script>

<template>
  <fieldset class="space-y-2">
    <legend class="mb-2 text-sm font-medium">
      Type<RequiredMark />
      <span class="font-normal text-muted-foreground">· how you use the card</span>
    </legend>
    <div class="overflow-hidden rounded-md border border-foreground/15" role="presentation">
      <label
        v-for="type in GIFT_CARD_ACCESS_TYPES"
        :key="type"
        class="flex cursor-pointer items-start gap-3 border-b border-foreground/10 px-3 py-2.5 transition-colors last:border-b-0 hover:bg-muted/50 has-[:checked]:bg-muted has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-inset"
      >
        <input
          v-model="model"
          type="radio"
          name="gift-card-type"
          :value="type"
          class="mt-1 size-4 shrink-0 accent-primary"
        >
        <component :is="ICONS[type]" class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="min-w-0">
          <span class="block text-sm font-medium">{{ ACCESS_TYPE_LABELS[type] }}</span>
          <span class="block text-xs text-muted-foreground">{{ ACCESS_TYPE_DESCRIPTIONS[type] }}</span>
        </span>
      </label>
    </div>
  </fieldset>
</template>
