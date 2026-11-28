<script setup lang="ts">
import type { Component } from 'vue'
import { ArrowDownUpIcon, CheckIcon, CoinsIcon, TagIcon, WalletIcon } from '@lucide/vue'
import {
  ACCESS_TYPE_LABELS,
  BALANCE_FILTER_LABELS,
  GIFT_CARD_ACCESS_TYPES,
  GIFT_CARD_BALANCE_FILTERS,
  GIFT_CARD_SORTS,
  SORT_LABELS,
  activeFacetCount,
  type GiftCardFilters,
  type GiftCardSort,
} from '#shared/gift-cards'

// Filters sheet (bottom sheet on phones, dialog on desktop), same look as the task Filters sheet: one section per
// filter (type, balance, currency) with tappable chips, "Any" as the empty choice; currency only when cards use
// more than one; sort last.
// Filtering is live; "Show N cards" just closes the sheet.
const props = defineProps<{
  currencies: string[]
  /** Cards shown with the current search, filters and tab (for the close button). */
  resultCount: number
}>()

const open = defineModel<boolean>('open', { required: true })
const filters = defineModel<GiftCardFilters>('filters', { required: true })
const sort = defineModel<GiftCardSort>('sort', { required: true })

interface Section {
  key: 'type' | 'currency' | 'balance'
  label: string
  icon: Component
  options: { value: string, label: string }[]
}

const sections = computed<Section[]>(() => {
  const list: Section[] = [
    {
      key: 'type',
      label: 'Type',
      icon: TagIcon,
      options: GIFT_CARD_ACCESS_TYPES.map(type => ({
        value: type,
        label: ACCESS_TYPE_LABELS[type],
      })),
    },
    {
      key: 'balance',
      label: 'Balance',
      icon: WalletIcon,
      options: GIFT_CARD_BALANCE_FILTERS.map(balance => ({
        value: balance,
        label: BALANCE_FILTER_LABELS[balance],
      })),
    },
  ]
  if (props.currencies.length > 1 || filters.value.currency) {
    list.push({
      key: 'currency',
      label: 'Currency',
      icon: CoinsIcon,
      options: props.currencies.map(currency => ({
        value: currency,
        label: currency,
      })),
    })
  }
  return list
})

function selected(key: Section['key'], value: string | null): boolean {
  return filters.value[key] === value
}

function set(key: Section['key'], value: string | null) {
  filters.value = {
    ...filters.value,
    [key]: value,
  }
}

function clear() {
  filters.value = {
    ...filters.value,
    type: null,
    currency: null,
    balance: null,
  }
}

const anyActive = computed(() => activeFacetCount(filters.value) > 0)

const chipClass = 'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
const chipIdle = 'border-foreground/20 bg-background hover:bg-muted'
const chipOn = 'border-primary bg-primary text-primary-foreground'
</script>

<template>
  <ResponsiveSheet v-model:open="open" title="Filters" description="Show only the gift cards you need." prevent-auto-focus>
    <div class="space-y-6 pb-1">
      <fieldset v-for="section in sections" :key="section.key">
        <legend class="mb-2.5 flex items-center gap-1.5 text-sm font-medium">
          <component :is="section.icon" class="size-4 text-muted-foreground" aria-hidden="true" />
          {{ section.label }}
        </legend>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            :aria-pressed="selected(section.key, null)"
            :class="[chipClass, selected(section.key, null) ? chipOn : chipIdle]"
            @click="set(section.key, null)"
          >
            <CheckIcon v-if="selected(section.key, null)" class="size-3.5" aria-hidden="true" />
            Any
          </button>
          <button
            v-for="option in section.options"
            :key="option.value"
            type="button"
            :aria-pressed="selected(section.key, option.value)"
            :class="[chipClass, selected(section.key, option.value) ? chipOn : chipIdle]"
            @click="set(section.key, selected(section.key, option.value) ? null : option.value)"
          >
            <CheckIcon v-if="selected(section.key, option.value)" class="size-3.5" aria-hidden="true" />
            {{ option.label }}
          </button>
        </div>
      </fieldset>

      <fieldset>
        <legend class="mb-2.5 flex items-center gap-1.5 text-sm font-medium">
          <ArrowDownUpIcon class="size-4 text-muted-foreground" aria-hidden="true" />
          Sort by
        </legend>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="option in GIFT_CARD_SORTS"
            :key="option"
            type="button"
            :aria-pressed="sort === option"
            :class="[chipClass, sort === option ? chipOn : chipIdle]"
            @click="sort = option"
          >
            <CheckIcon v-if="sort === option" class="size-3.5" aria-hidden="true" />
            {{ SORT_LABELS[option] }}
          </button>
        </div>
      </fieldset>

      <div class="flex items-center gap-2 border-t border-foreground/10 pt-4">
        <Button type="button" variant="ghost" :disabled="!anyActive" @click="clear">
          Clear all
        </Button>
        <Button type="button" class="flex-1" @click="open = false">
          Show {{ props.resultCount }} {{ props.resultCount === 1 ? 'card' : 'cards' }}
        </Button>
      </div>
    </div>
  </ResponsiveSheet>
</template>
