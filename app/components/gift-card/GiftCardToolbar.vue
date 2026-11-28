<script setup lang="ts">
import type { Component } from 'vue'
import { useEventListener } from '@vueuse/core'
import { CoinsIcon, SearchIcon, SlidersHorizontalIcon, TagIcon, WalletIcon, XIcon } from '@lucide/vue'
import {
  ACCESS_TYPE_LABELS,
  BALANCE_FILTER_LABELS,
  GIFT_CARD_STATUS_TABS,
  STATUS_TAB_DESCRIPTIONS,
  STATUS_TAB_LABELS,
  activeFacetCount,
  type GiftCardFilters,
  type GiftCardStatusTab,
} from '#shared/gift-cards'

// Above the gift card list, same layout as the task list (TaskToolbar): search + Filters button, then the active
// search/filters as removable chips, then the status tabs with counts. Type, currency and sort are in the
// Filters sheet.
const props = defineProps<{
  /** Cards per tab, with search and filters applied. */
  counts: Record<GiftCardStatusTab, number>
}>()

const emit = defineEmits<{
  openFilters: []
}>()

const filters = defineModel<GiftCardFilters>('filters', { required: true })

interface ActiveChip {
  key: 'query' | 'type' | 'currency' | 'balance'
  icon: Component
  /** Screen readers: "Remove search: ikea". */
  sectionLabel: string
  label: string
}

const chips = computed<ActiveChip[]>(() => {
  const list: ActiveChip[] = []
  const text = filters.value.query.trim()
  if (text) {
    list.push({
      key: 'query',
      icon: SearchIcon,
      sectionLabel: 'Search',
      label: `“${text}”`,
    })
  }
  if (filters.value.type) {
    list.push({
      key: 'type',
      icon: TagIcon,
      sectionLabel: 'Type',
      label: ACCESS_TYPE_LABELS[filters.value.type],
    })
  }
  if (filters.value.currency) {
    list.push({
      key: 'currency',
      icon: CoinsIcon,
      sectionLabel: 'Currency',
      label: filters.value.currency,
    })
  }
  if (filters.value.balance) {
    list.push({
      key: 'balance',
      icon: WalletIcon,
      sectionLabel: 'Balance',
      label: BALANCE_FILTER_LABELS[filters.value.balance],
    })
  }
  return list
})

const facetCount = computed(() => activeFacetCount(filters.value))

function remove(key: ActiveChip['key']) {
  filters.value = {
    ...filters.value,
    ...(key === 'query' ? { query: '' } : { [key]: null }),
  }
}

function clearAll() {
  filters.value = {
    ...filters.value,
    query: '',
    type: null,
    currency: null,
    balance: null,
  }
}

function setQuery(value: string) {
  filters.value = {
    ...filters.value,
    query: value,
  }
}

function setStatus(status: GiftCardStatusTab) {
  filters.value = {
    ...filters.value,
    status,
  }
}

const searchBox = useTemplateRef<HTMLElement>('searchBox')

// Desktop: "/" or Ctrl/Cmd+K focuses search (docs/05), unless already typing somewhere.
if (import.meta.client) {
  useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    const typing = target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
    if ((event.key === '/' && !typing) || (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey))) {
      event.preventDefault()
      searchBox.value?.querySelector('input')?.focus()
    }
  })
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center gap-2">
      <div ref="searchBox" class="relative min-w-0 flex-1">
        <SearchIcon class="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          :model-value="filters.query"
          type="search"
          aria-label="Search gift cards"
          aria-description="Searches merchant, name and instructions"
          placeholder="Merchant, name, notes"
          dir="auto"
          autocomplete="off"
          enterkeyhint="search"
          class="h-10 ps-9 pe-9 [&::-webkit-search-cancel-button]:hidden"
          @update:model-value="setQuery(String($event))"
          @keydown.esc="setQuery('')"
        />
        <Button
          v-if="filters.query"
          type="button"
          variant="ghost"
          size="icon-sm"
          class="absolute end-1 top-1/2 -translate-y-1/2"
          aria-label="Clear search"
          @click="setQuery('')"
        >
          <XIcon />
        </Button>
      </div>
      <Button
        type="button"
        variant="outline"
        class="h-10 shrink-0 gap-2"
        :aria-label="facetCount ? `Filters (${facetCount} active)` : 'Filters'"
        @click="emit('openFilters')"
      >
        <SlidersHorizontalIcon />
        Filters
        <span
          v-if="facetCount"
          class="grid size-5 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
          aria-hidden="true"
        >{{ facetCount }}</span>
      </Button>
    </div>

    <!-- What is narrowing the list: search text and filters, each removable. -->
    <div v-if="chips.length" class="flex flex-wrap items-center gap-2" aria-label="Active search and filters">
      <button
        v-for="chip in chips"
        :key="chip.key"
        type="button"
        class="inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-foreground/20 bg-muted ps-2.5 pe-2 text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
        :aria-label="`Remove ${chip.sectionLabel.toLowerCase()}: ${chip.label}`"
        @click="remove(chip.key)"
      >
        <component :is="chip.icon" class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="truncate" dir="auto">{{ chip.label }}</span>
        <XIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <Button type="button" variant="ghost" size="sm" class="h-8 text-muted-foreground" @click="clearAll">
        Clear all
      </Button>
    </div>

    <div class="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Show">
      <Button
        v-for="tab in GIFT_CARD_STATUS_TABS"
        :key="tab"
        type="button"
        size="sm"
        :variant="filters.status === tab ? 'outline' : 'ghost'"
        :aria-pressed="filters.status === tab"
        :aria-label="`${STATUS_TAB_DESCRIPTIONS[tab]}, ${props.counts[tab]}`"
        :title="STATUS_TAB_DESCRIPTIONS[tab]"
        class="gap-1 px-1"
        @click="setStatus(tab)"
      >
        {{ STATUS_TAB_LABELS[tab] }}
        <span class="text-xs font-normal text-muted-foreground tabular-nums">{{ props.counts[tab] }}</span>
      </Button>
    </div>
  </div>
</template>
