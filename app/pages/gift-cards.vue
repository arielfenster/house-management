<script setup lang="ts">
import { PlusIcon, SearchIcon, WalletCardsIcon } from '@lucide/vue'
import {
  EMPTY_GIFT_CARD_FILTERS,
  countByStatusTab,
  currenciesInUse,
  filterGiftCards,
  formatMoney,
  hasActiveFilters,
  listStateFromQuery,
  listStateToQuery,
  sortGiftCards,
  summarizeGiftCards,
  type GiftCardFilters,
  type GiftCardSort,
} from '#shared/gift-cards'
import type { GiftCardItem } from '~/composables/use-gift-cards'

// Gift cards (features/GIFT-CARDS.md): summary line, then the same toolbar as the task list: search (merchant,
// custom name, instructions) + Filters sheet (type, balance, currency, sort), active search/filters as removable chips, and
// status tabs with counts. Filters live in the URL query so they survive reload and back. All cards are loaded;
// filtering happens in the browser (shared/gift-cards.ts).
const {
  data: cards,
  pending,
  error,
  refresh,
  today,
  createCard,
  updateCard,
  fetchSecrets,
  spendCard,
  setBalance,
  deleteCard,
  useUpCard,
} = useGiftCards()

const route = useRoute()
const router = useRouter()

const initial = listStateFromQuery(route.query)
const filters = ref<GiftCardFilters>(initial.filters)
const sort = ref<GiftCardSort>(initial.sort)

watch([filters, sort], () => {
  const query = listStateToQuery({ filters: filters.value, sort: sort.value })
  // Keep other query keys (e.g. ?card=<id> for the detail sheet).
  const rest = Object.fromEntries(Object.entries(route.query).filter(([key]) => !['q', 'type', 'status', 'currency', 'sort'].includes(key)))
  void router.replace({ query: { ...rest, ...query } })
}, { deep: true })

const currencies = computed(() => currenciesInUse(cards.value))
// A currency filter for a currency no card uses any more falls back to all.
watch(currencies, (list) => {
  if (filters.value.currency && !list.includes(filters.value.currency)) {
    filters.value = {
      ...filters.value,
      currency: null,
    }
  }
})

const visibleCards = computed(() => sortGiftCards(filterGiftCards(cards.value, filters.value, today.value), sort.value))
const summary = computed(() => summarizeGiftCards(visibleCards.value, today.value))
const counts = computed(() => countByStatusTab(cards.value, filters.value, today.value))
const narrowed = computed(() => hasActiveFilters(filters.value))
const filtersOpen = ref(false)

function clearAll() {
  filters.value = { ...EMPTY_GIFT_CARD_FILTERS }
}

// Create / edit sheet (GIFT-007): `formCardId` null = create.
const formOpen = ref(false)
const formCardId = ref<string | null>(null)
const formCard = computed(() => cards.value.find(c => c.id === formCardId.value) ?? null)

function findCard(id: string) {
  return cards.value.find(c => c.id === id) ?? null
}

function openCreate() {
  formCardId.value = null
  formOpen.value = true
}

// Detail sheet (GIFT-008), deep-linkable as ?card=<id>. Looked up by id so it follows edits and closes when the
// card disappears (deleted or used up, here or by the other member).
const detailOpen = ref(false)
const detailId = ref<string | null>(typeof route.query.card === 'string' ? route.query.card : null)
const detailCard = computed(() => cards.value.find(c => c.id === detailId.value) ?? null)

function openCard(id: string) {
  detailId.value = id
  detailOpen.value = true
}

onMounted(() => {
  if (detailId.value) {
    detailOpen.value = true
  }
})

watch(detailOpen, (isOpen) => {
  const { card: _card, ...rest } = route.query
  void router.replace({ query: isOpen && detailId.value ? { ...rest, card: detailId.value } : rest })
})

watch(detailCard, (card) => {
  if (!card && !pending.value) {
    detailOpen.value = false
    amountOpen.value = false
  }
})

function editFromDetail() {
  detailOpen.value = false
  formCardId.value = detailId.value
  formOpen.value = true
}

// Spend / update balance (GIFT-009)
const amountOpen = ref(false)
const amountMode = ref<'spend' | 'balance'>('spend')

function openAmount(mode: 'spend' | 'balance') {
  amountMode.value = mode
  detailOpen.value = false
  amountOpen.value = true
}

async function submitAmount(card: GiftCardItem, amountMinor: number | null): Promise<string | null> {
  if (amountMode.value === 'spend') {
    return amountMinor === null ? 'Enter an amount.' : spendCard(card, amountMinor)
  }
  return setBalance(card, amountMinor)
}

function deleteFromDetail() {
  const card = detailCard.value
  if (card) {
    detailOpen.value = false
    deleteCard(card)
  }
}

const loading = computed(() => pending.value && !cards.value.length)
</script>

<template>
  <div class="pb-20 md:pb-0">
    <!-- pb-20 (phones): room under the list for the floating "Add card" button. -->
    <PageHeader title="Gift cards">
      <template #actions>
        <Button size="sm" class="hidden md:inline-flex" @click="openCreate">
          <PlusIcon />
          Add card
        </Button>
      </template>
    </PageHeader>

    <div v-if="cards.length" class="mb-3 space-y-3">
      <!-- Summary line: computed from the cards currently shown. -->
      <p class="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" data-testid="gift-card-summary">
        <span class="font-medium text-foreground">
          {{ narrowed ? `${summary.count} of ${cards.length}` : summary.count }} {{ (narrowed ? cards.length : summary.count) === 1 ? 'card' : 'cards' }}
        </span>
        <template v-for="total in summary.totals" :key="total.currency">
          <span aria-hidden="true">·</span>
          <span class="tabular-nums">{{ formatMoney(total.minor, total.currency) }}</span>
        </template>
        <template v-if="summary.expiringSoon && filters.status !== 'expiring'">
          <span aria-hidden="true">·</span>
          <button
            type="button"
            class="font-medium text-amber-600 underline-offset-2 hover:underline dark:text-amber-400"
            @click="filters = { ...filters, status: 'expiring' }"
          >
            {{ summary.expiringSoon }} expiring soon
          </button>
        </template>
      </p>

      <GiftCardToolbar v-model:filters="filters" :counts="counts" @open-filters="filtersOpen = true" />
    </div>

    <div v-if="loading" class="rounded-lg border border-foreground/20 bg-card shadow-xs" aria-busy="true" aria-label="Loading gift cards">
      <div v-for="i in 4" :key="i" class="flex h-14 items-center gap-3 border-b border-foreground/10 px-4 last:border-b-0">
        <div class="h-3 flex-1 rounded bg-muted" :style="{ maxWidth: `${35 + ((i * 17) % 40)}%` }" />
        <div class="h-3 w-16 rounded bg-muted" />
      </div>
    </div>

    <div v-else-if="error" class="py-12 text-center text-sm text-muted-foreground" role="alert">
      Could not load your gift cards.
      <Button variant="link" size="sm" @click="refresh()">
        Try again
      </Button>
    </div>

    <EmptyState
      v-else-if="!cards.length"
      title="No gift cards yet"
      description="Keep vouchers, gift cards and prepaid cards here, ready to show at the till."
    >
      <WalletCardsIcon />
    </EmptyState>

    <EmptyState v-else-if="!visibleCards.length" title="No cards match" description="Try other words, another tab or fewer filters.">
      <SearchIcon />
      <template #action>
        <Button variant="outline" size="sm" @click="clearAll">
          Clear filters
        </Button>
      </template>
    </EmptyState>

    <ul v-else aria-label="Gift cards" class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs">
      <GiftCardRow
        v-for="card in visibleCards"
        :key="card.id"
        :card="card"
        :today="today"
        @open="openCard(card.id)"
      />
    </ul>

    <GiftCardFiltersSheet
      v-model:open="filtersOpen"
      v-model:filters="filters"
      v-model:sort="sort"
      :currencies="currencies"
      :result-count="visibleCards.length"
    />

    <GiftCardFormSheet
      v-model:open="formOpen"
      :card="formCard"
      :create="createCard"
      :update="updateCard"
      :fetch-secrets="fetchSecrets"
      :find-card="findCard"
      @used-up="useUpCard"
    />

    <GiftCardDetailSheet
      v-model:open="detailOpen"
      :card="detailCard"
      :today="today"
      :fetch-secrets="fetchSecrets"
      @edit="editFromDetail"
      @spend="openAmount('spend')"
      @update-balance="openAmount('balance')"
      @delete="deleteFromDetail"
    />

    <GiftCardAmountSheet v-model:open="amountOpen" :mode="amountMode" :card="detailCard" :submit="submitAmount" />

    <!-- Phones: floating "Add card" button, bottom right just above the nav bar. -->
    <Button
      class="fixed end-4 bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] z-30 h-14 gap-2 rounded-full px-5 text-base shadow-lg md:hidden"
      @click="openCreate"
    >
      <PlusIcon class="size-5" />
      Add card
    </Button>
  </div>
</template>
