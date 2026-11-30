<script setup lang="ts">
import { CloudOffIcon, ListChecksIcon, PlusIcon, RefreshCwIcon } from '@lucide/vue'
import type { TaskListItem } from '~/composables/use-tasks'
import { countByStatus, filterTasks, groupTasks, matchesFacets } from '#shared/task-filter'
import { doneLabel } from '#shared/task-list'

// Tasks: "New task" (full form; header on desktop, floating button on phones), quick add, search + Filters sheet + status tabs (TASKS-009),
// open tasks sorted overdue → soonest → undated, one-tap completion with undo (TASKS-006),
// create/edit/delete sheet (TASKS-007/008) with history (TASKS-010).
// Offline (PWA-008, D37): the list comes from the device copy; completing is queued and synced later (a line under
// quick add says so); other changes say they need the connection.
const {
  tasks,
  today,
  timezone,
  pending,
  error,
  refresh,
  quickAdd,
  complete,
  saveTask,
  deleteTask,
  completedTasks,
  completedLoaded,
  completedPending,
  completedError,
  loadCompleted,
  reopen,
  offline,
  pendingCompletions,
  syncing,
} = useTasks()

function completions(n: number): string {
  return n === 1 ? '1 completion' : `${n} completions`
}

/** The offline / sync line under quick add, or null when everything is saved. */
const syncStatus = computed((): string | null => {
  if (offline.value) {
    return pendingCompletions.value
      ? `Offline · ${completions(pendingCompletions.value)} will sync when you’re back online`
      : 'Offline · you can still complete tasks; they sync when you’re back online'
  }
  if (pendingCompletions.value) {
    return syncing.value ? `Syncing ${completions(pendingCompletions.value)}…` : `${completions(pendingCompletions.value)} waiting to sync`
  }
  return null
})
const { data: members } = useHouseholdMembers()
const { values: categories } = useTaskList('task_categories')
const { values: rooms } = useTaskList('rooms')
const { status, facets, filtersOpen, groupBy, clearFacets, clearAll } = useTaskFilters()
const { sections: filterSections, activeFilters, setFilter } = useTaskFilterSections(rooms, categories, members)

/** Quick add text; "New task" carries it into the full form. */
const quickTitle = ref('')

const memberNames = computed(() => new Map(members.value.map(m => [m.id, m.displayName])))

const counts = computed(() => countByStatus(tasks.value, facets.value, today.value))
const narrowed = computed(() => activeFilters.value.length > 0 || facets.value.query.trim() !== '')

const showingCompleted = computed(() => status.value === 'completed')
const visibleTasks = computed(() => {
  if (status.value === 'completed') {
    return completedTasks.value.filter(task => matchesFacets(task, facets.value))
  }
  return filterTasks(tasks.value, status.value, facets.value, today.value)
})

// Grouped under room/category headings (FB-003, D39); one unnamed group when not grouping.
const taskGroups = computed(() => groupTasks(visibleTasks.value, groupBy.value))
const noGroupName = computed(() => (groupBy.value === 'room' ? 'No room' : 'No category'))

// The Done tab loads completed tasks the first time it is shown.
watch(status, (value) => {
  if (value === 'completed' && !completedLoaded.value) {
    void loadCompleted()
  }
}, { immediate: true })

const loading = computed(() => (showingCompleted.value ? completedPending.value && !completedLoaded.value : pending.value && !tasks.value.length))

const emptyMessage = computed(() => {
  if (narrowed.value) {
    return {
      title: 'No matching tasks',
      description: 'Try other words or clear the filters.',
    }
  }
  switch (status.value) {
    case 'upcoming':
      return {
        title: 'Nothing coming up',
        description: 'Tasks with a due date of today or later show here.',
      }
    case 'overdue':
      return {
        title: 'Nothing overdue',
        description: 'You are all caught up.',
      }
    case 'completed':
      return {
        title: 'No completed tasks yet',
        description: 'One-time tasks you tick off show here. Repeating tasks move to their next date instead.',
      }
    default:
      return {
        title: 'No tasks yet',
        description: 'Type one above and press Enter — for example “Water plants”.',
      }
  }
})

const sheetOpen = ref(false)
const editing = ref<TaskListItem | null>(null)
const initialTitle = ref('')

function openNew() {
  editing.value = null
  initialTitle.value = quickTitle.value.trim()
  quickTitle.value = ''
  sheetOpen.value = true
}

function openTask(task: TaskListItem) {
  editing.value = task
  initialTitle.value = ''
  sheetOpen.value = true
}

// Deep link `?task=<id>` (a tapped reminder notification, NOTIF-002): open that task once the list has it, then
// drop the parameter so closing the sheet or reloading does not reopen it.
const route = useRoute()
const router = useRouter()
watch([() => route.query.task, tasks], ([taskId]) => {
  if (typeof taskId !== 'string') {
    return
  }
  const task = tasks.value.find(t => t.id === taskId)
  if (!task && pending.value) {
    return
  }
  const { task: _task, ...rest } = route.query
  void router.replace({ query: rest })
  if (task) {
    openTask(task)
  }
}, { immediate: true })

async function onListsChanged() {
  await refresh()
  if (completedLoaded.value) {
    await loadCompleted()
  }
}
</script>

<template>
  <div class="pb-20 md:pb-0">
    <!-- pb-20 (phones): room under the list for the floating "New task" button. -->
    <PageHeader title="Tasks">
      <template #actions>
        <!-- Desktop: in the header. Phones use the floating button below (thumb reach, away from the account icon). -->
        <Button size="sm" class="hidden md:inline-flex" @click="openNew">
          <PlusIcon />
          New task
        </Button>
      </template>
    </PageHeader>

    <TaskQuickAdd v-model="quickTitle" :add="quickAdd" class="mb-3" />
    <ClientOnly>
      <p v-if="syncStatus" class="-mt-1 mb-3 flex items-center gap-1.5 text-xs text-muted-foreground" role="status" data-testid="tasks-sync-status">
        <CloudOffIcon v-if="offline" class="size-3.5 shrink-0" aria-hidden="true" />
        <RefreshCwIcon v-else class="size-3.5 shrink-0" :class="{ 'motion-safe:animate-spin': syncing }" aria-hidden="true" />
        {{ syncStatus }}
      </p>
    </ClientOnly>

    <TaskToolbar
      :counts="counts"
      :active-filters="activeFilters"
      class="mb-3"
      @remove-filter="setFilter($event, null)"
      @clear-filters="clearFacets"
    />

    <ListSkeleton v-if="loading" label="Loading tasks" leading="circle" trailing />

    <LoadError v-else-if="error && !showingCompleted" what="your tasks" @retry="refresh()" />

    <LoadError v-else-if="completedError && !completedLoaded && showingCompleted" what="completed tasks" @retry="loadCompleted()" />

    <EmptyState v-else-if="!visibleTasks.length" :title="emptyMessage.title" :description="emptyMessage.description">
      <ListChecksIcon />
      <template v-if="narrowed" #action>
        <Button variant="outline" size="sm" @click="clearAll">
          Clear search and filters
        </Button>
      </template>
    </EmptyState>

    <!-- One bordered box with dividers between rows (docs/05: separators, not cards). -->
    <ul v-else-if="groupBy === 'none'" :aria-label="showingCompleted ? 'Completed tasks' : 'Tasks'" class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs">
      <TaskRow
        v-for="task in visibleTasks"
        :key="task.id"
        :task="task"
        :today="today"
        :assignee-name="task.assignedTo ? memberNames.get(task.assignedTo) : null"
        :done-text="task.completedAt ? doneLabel(task.completedAt, timezone, today) : null"
        @complete="complete(task)"
        @reopen="reopen(task)"
        @open="openTask(task)"
      />
    </ul>

    <!-- Grouped (FB-003): the same box, with a small heading per room/category like the shopping sections. -->
    <div v-else class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs" data-testid="task-groups">
      <section
        v-for="group in taskGroups"
        :key="group.key"
        :aria-labelledby="`task-group-${group.key || 'none'}`"
        class="border-b border-foreground/10 last:border-b-0"
      >
        <h2
          :id="`task-group-${group.key || 'none'}`"
          class="flex items-baseline gap-2 border-b border-foreground/10 bg-muted/50 px-4 pt-3 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          <span class="min-w-0 truncate" dir="auto">{{ group.name ?? noGroupName }}</span>
          <span class="font-normal tabular-nums">{{ group.tasks.length }}</span>
        </h2>
        <ul :aria-label="group.name ?? noGroupName">
          <TaskRow
            v-for="task in group.tasks"
            :key="task.id"
            :task="task"
            :today="today"
            :grouped-by="groupBy"
            :assignee-name="task.assignedTo ? memberNames.get(task.assignedTo) : null"
            :done-text="task.completedAt ? doneLabel(task.completedAt, timezone, today) : null"
            @complete="complete(task)"
            @reopen="reopen(task)"
            @open="openTask(task)"
          />
        </ul>
      </section>
    </div>

    <TaskFormSheet
      v-model:open="sheetOpen"
      :task="editing"
      :initial-title="initialTitle"
      :members="members"
      :today="today"
      :timezone="timezone"
      :save="saveTask"
      @delete="deleteTask"
      @lists-changed="onListsChanged"
    />

    <!-- Phones: floating "New task" button, bottom right just above the nav bar. -->
    <Button
      class="fixed end-4 bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] z-30 h-14 gap-2 rounded-full px-5 text-base shadow-lg md:hidden"
      @click="openNew"
    >
      <PlusIcon class="size-5" />
      New task
    </Button>

    <TaskFiltersSheet
      v-model:open="filtersOpen"
      :sections="filterSections"
      :result-count="visibleTasks.length"
      @set="setFilter"
      @clear="clearFacets"
    />
  </div>
</template>
