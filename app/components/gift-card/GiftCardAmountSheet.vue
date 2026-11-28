<script setup lang="ts">
import { formatBalance, formatMoney, minorToDecimal, parseMoney, toMinor } from '#shared/gift-cards'
import type { GiftCardItem } from '~/composables/use-gift-cards'

// One amount field (GIFT-009, features/GIFT-CARDS.md §5):
// - spend: amount > 0 and ≤ balance; the exact balance uses the card up (button says so).
// - balance: the latest known balance; empty = unknown, 0 = used up (card deleted, D29).
// Amounts are parsed to minor units; nothing here does float arithmetic.
const props = defineProps<{
  mode: 'spend' | 'balance'
  card: GiftCardItem | null
  submit: (card: GiftCardItem, amountMinor: number | null) => Promise<string | null>
}>()

const open = defineModel<boolean>('open', { required: true })

const amount = ref('')
const error = ref('')
const saving = ref(false)

const balanceMinor = computed(() => (props.card?.currentBalance == null ? null : toMinor(props.card.currentBalance)))
const parsed = computed(() => (amount.value.trim() === '' ? null : parseMoney(amount.value)))
const title = computed(() => (props.mode === 'spend' ? 'Record spending' : 'Update balance'))
const usesUp = computed(() => {
  if (props.mode === 'spend') {
    return parsed.value !== null && parsed.value === balanceMinor.value
  }
  return parsed.value === 0
})
const submitLabel = computed(() => {
  if (saving.value) {
    return 'Saving…'
  }
  if (usesUp.value) {
    return props.mode === 'spend' ? 'Use full balance — card will be deleted' : 'Balance is 0 — delete card'
  }
  return props.mode === 'spend' ? 'Record spending' : 'Save balance'
})

watch(open, (isOpen) => {
  if (isOpen) {
    error.value = ''
    saving.value = false
    amount.value = props.mode === 'balance' && balanceMinor.value !== null ? minorToDecimal(balanceMinor.value) : ''
  }
})

async function onSubmit() {
  const card = props.card
  if (!card) {
    return
  }
  error.value = ''
  const text = amount.value.trim()
  const value = parsed.value
  if (props.mode === 'spend') {
    if (value === null || value <= 0) {
      error.value = 'Enter an amount like 75 or 49.90.'
      return
    }
    if (balanceMinor.value === null) {
      error.value = 'Update the balance first.'
      return
    }
    if (value > balanceMinor.value) {
      error.value = `That is more than the balance (${formatMoney(balanceMinor.value, card.currency)}).`
      return
    }
  } else if (text !== '' && value === null) {
    error.value = 'Enter an amount like 120 or 49.90, or leave it empty if unknown.'
    return
  }
  saving.value = true
  const message = await props.submit(card, value)
  saving.value = false
  if (message) {
    error.value = message
    return
  }
  open.value = false
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" :title="title" :description="props.card ? `${props.card.merchant} · ${formatBalance(props.card.currentBalance, props.card.currency)}` : undefined">
    <form v-if="props.card" class="space-y-4 pb-1" novalidate @submit.prevent="onSubmit">
      <div class="space-y-2">
        <label for="gift-card-amount" class="block text-sm font-medium">
          {{ props.mode === 'spend' ? `Amount spent (${props.card.currency})` : `Current balance (${props.card.currency})` }}<RequiredMark v-if="props.mode === 'spend'" />
        </label>
        <Input
          id="gift-card-amount"
          v-model="amount"
          inputmode="decimal"
          autocomplete="off"
          dir="ltr"
          :placeholder="props.mode === 'spend' ? '0.00' : 'Unknown'"
          :aria-required="props.mode === 'spend' ? true : undefined"
          :aria-invalid="error ? true : undefined"
          autofocus
        />
        <p v-if="props.mode === 'balance'" class="text-xs text-muted-foreground">
          Check the balance on the merchant's site or receipt. Leave empty if you don't know it.
        </p>
      </div>
      <p v-if="error" role="alert" class="text-sm text-destructive">
        {{ error }}
      </p>
      <Button type="submit" class="w-full" :variant="usesUp ? 'destructive' : 'default'" :disabled="saving">
        {{ submitLabel }}
      </Button>
    </form>
  </ResponsiveSheet>
</template>
