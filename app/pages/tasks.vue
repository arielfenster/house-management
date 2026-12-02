<script setup lang="ts">
import {
  CalendarIcon,
  CheckCheckIcon,
  CloudOffIcon,
  DoorOpenIcon,
  ListChecksIcon,
  LockIcon,
  PlusIcon,
  RefreshCwIcon,
  SquareCheckIcon,
  TagIcon,
  Trash2Icon,
  UserRoundIcon,
  UsersIcon,
} from '@lucide/vue'
import type { Component } from 'vue'
import type { BulkOption } from '~/components/task/TaskBulkSheet.vue'
import { taskCount, type BulkField } from '#shared/task-bulk'
import type { TaskListItem } from '~/composables/use-tasks'
import { countByStatus, filterTasks, groupTasks, splitByVisibility } from '#shared/task-filter'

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
  completeMany,
  deleteMany,
  updateMany,
  offline,
  pendingCompletions,
  syncing,
} = useTasks()

// ---------------------------------------------------------------------------------------------------------------------
// Multi-select edit (FB-005, D41): "Multi-select" turns the rows into checkboxes; a bar at the bottom applies one
// action to every selected task (one Undo).
// ---------------------------------------------------------------------------------------------------------------------
const selecting = ref(false)
const selection = ref(new Set<string>())

function toggleSelecting() {
  selecting.value = !selecting.value
  selection.value = new Set()
}

function toggleSelected(id: string) {
  const next = new Set(selection.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  selection.value = next
}

/** Selected tasks that are still shown (a task can leave the list while selected). */
const selectedIds = computed(() => visibleTasks.value.filter(t => selection.value.has(t.id)).map(t => t.id))
const allSelected = computed(() => visibleTasks.value.length > 0 && selectedIds.value.length === visibleTasks.value.length)

function toggleAll() {
  selection.value = allSelected.value ? new Set() : new Set(visibleTasks.value.map(t => t.id))
}

function finishSelecting() {
  selecting.value = false
  selection.value = new Set()
}

function bulkComplete() {
  completeMany(selectedIds.value)
  finishSelecting()
}

function bulkDelete() {
  deleteMany(selectedIds.value)
  finishSelecting()
}

/** The field being picked in the bulk sheet. */
const bulkField = ref<BulkField | null>(null)

const bulkOptions = computed((): BulkOption[] => {
  switch (bulkField.value) {
    case 'assignedTo':
      return [{ value: null, label: 'Anyone' }, ...members.value.map(m => ({ value: m.id, label: m.displayName }))]
    case 'categoryId':
      return [{ value: null, label: 'None' }, ...categories.value.map(c => ({ value: c.id, label: c.name }))]
    case 'roomId':
      return [{ value: null, label: 'None' }, ...rooms.value.map(r => ({ value: r.id, label: r.name }))]
    default:
      return []
  }
})

/** Toast wording per field, e.g. "Room set to Kitchen for 3 tasks". */
function bulkDescription(field: BulkField, value: string | null): string {
  const label = bulkOptions.value.find(o => o.value === value)?.label
  switch (field) {
    case 'assignedTo':
      return value ? `Assigned to ${label}` : 'Unassigned'
    case 'categoryId':
      return value ? `Category set to ${label}` : 'Category cleared'
    case 'roomId':
      return value ? `Room set to ${label}` : 'Room cleared'
    case 'dueDate':
      return 'Due date set'
  }
}

async function applyBulk(value: string | null) {
  const field = bulkField.value
  if (!field) {
    return
  }
  // The label comes from the open picker's options: read it before closing the sheet.
  const description = bulkDescription(field, value)
  bulkField.value = null
  await updateMany(selectedIds.value, field, value, description)
}

interface BulkAction {
  key: string
  label: string
  icon: Component
  run: () => void
  destructive?: boolean
}

const BULK_ACTIONS: BulkAction[] = [
  { key: 'complete', label: 'Complete', icon: CheckCheckIcon, run: bulkComplete },
  { key: 'assign', label: 'Assign', icon: UserRoundIcon, run: () => {
 bulkField.value = 'assignedTo' 
} },
  { key: 'category', label: 'Category', icon: TagIcon, run: () => {
 bulkField.value = 'categoryId' 
} },
  { key: 'room', label: 'Room', icon: DoorOpenIcon, run: () => {
 bulkField.value = 'roomId' 
} },
  { key: 'due', label: 'Due date', icon: CalendarIcon, run: () => {
 bulkField.value = 'dueDate' 
} },
  { key: 'delete', label: 'Delete', icon: Trash2Icon, run: bulkDelete, destructive: true },
]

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

const visibleTasks = computed(() => filterTasks(tasks.value, status.value, facets.value, today.value))

// Private above Shared when any private task is shown (FB-015); each then grouped by room/category/assignee (FB-003).
const visibilitySections = computed(() => splitByVisibility(visibleTasks.value))
const NO_GROUP_NAME = {
  room: 'No room',
  category: 'No category',
  assignee: 'Unassigned',
} as const
const noGroupName = computed(() => (groupBy.value === 'none' ? '' : NO_GROUP_NAME[groupBy.value]))

const loading = computed(() => pending.value && !tasks.value.length)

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
}
</script>

<template>
  <div :class="selecting ? 'pb-36 md:pb-28' : 'pb-20 md:pb-0'">
    <!-- pb-20 (phones): room under the list for the floating "New task" button; more while the select bar shows. -->
    <PageHeader title="Tasks">
      <template #actions>
        <Button
          :variant="selecting ? 'default' : 'ghost'"
          size="sm"
          class="h-9"
          :aria-pressed="selecting"
          @click="toggleSelecting"
        >
          <SquareCheckIcon v-if="!selecting" />
          {{ selecting ? 'Done' : 'Multi-select' }}
        </Button>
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

    <LoadError v-else-if="error" what="your tasks" @retry="refresh()" />

    <EmptyState v-else-if="!visibleTasks.length" :title="emptyMessage.title" :description="emptyMessage.description">
      <ListChecksIcon />
      <template v-if="narrowed" #action>
        <Button variant="outline" size="sm" @click="clearAll">
          Clear search and filters
        </Button>
      </template>
    </EmptyState>

    <!--
      Private tasks (FB-015, D44): when any are shown, a "Private" section (only you see these) sits above "Shared";
      otherwise one list as before. Each section is one bordered box with dividers between rows (docs/05: separators,
      not cards); grouped (FB-003), with a small heading per room/category/assignee like the shopping sections.
    -->
    <div v-else class="space-y-5">
      <section
        v-for="section in visibilitySections"
        :key="section.key"
        :aria-labelledby="section.key === 'all' ? undefined : `task-section-${section.key}`"
        :data-testid="`task-section-${section.key}`"
      >
        <h2
          v-if="section.key !== 'all'"
          :id="`task-section-${section.key}`"
          class="mb-1.5 flex items-center gap-1.5 px-1 text-sm font-semibold"
        >
          <LockIcon v-if="section.key === 'private'" class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <UsersIcon v-else class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {{ section.key === 'private' ? 'Private' : 'Shared' }}
          <span class="font-normal text-muted-foreground tabular-nums">{{ section.tasks.length }}</span>
          <span v-if="section.key === 'private'" class="ms-auto text-xs font-normal text-muted-foreground">Only you can see these</span>
        </h2>

        <ul
          v-if="groupBy === 'none'"
          :aria-label="section.key === 'private' ? 'Private tasks' : section.key === 'shared' ? 'Shared tasks' : 'Tasks'"
          class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs"
        >
          <TaskRow
            v-for="task in section.tasks"
            :key="task.id"
            :task="task"
            :today="today"
            :assignee-name="task.assignedTo ? memberNames.get(task.assignedTo) : null"
            :selecting="selecting"
            :selected="selection.has(task.id)"
            @complete="complete(task)"
            @open="openTask(task)"
            @toggle="toggleSelected(task.id)"
          />
        </ul>

        <div v-else class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs" data-testid="task-groups">
          <section
            v-for="group in groupTasks(section.tasks, groupBy, memberNames)"
            :key="group.key"
            :aria-labelledby="`task-group-${section.key}-${group.key || 'none'}`"
            class="border-b border-foreground/10 last:border-b-0"
          >
            <component
              :is="section.key === 'all' ? 'h2' : 'h3'"
              :id="`task-group-${section.key}-${group.key || 'none'}`"
              class="flex items-baseline gap-2 border-b border-foreground/15 bg-group-heading px-4 pt-3 pb-1.5 text-xs font-semibold tracking-wide text-group-heading-foreground uppercase"
            >
              <span class="min-w-0 truncate" dir="auto">{{ group.name ?? noGroupName }}</span>
              <span class="font-normal tabular-nums">{{ group.tasks.length }}</span>
            </component>
            <ul :aria-label="group.name ?? noGroupName">
              <TaskRow
                v-for="task in group.tasks"
                :key="task.id"
                :task="task"
                :today="today"
                :grouped-by="groupBy"
                :assignee-name="task.assignedTo ? memberNames.get(task.assignedTo) : null"
                :selecting="selecting"
                :selected="selection.has(task.id)"
                @complete="complete(task)"
                @open="openTask(task)"
                @toggle="toggleSelected(task.id)"
              />
            </ul>
          </section>
        </div>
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
      v-if="!selecting"
      class="fixed end-4 bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] z-30 h-14 gap-2 rounded-full px-5 text-base shadow-lg md:hidden"
      @click="openNew"
    >
      <PlusIcon class="size-5" />
      New task
    </Button>

    <!-- Multi-select bar (FB-005): above the nav bar on phones, at the bottom of the content on desktop. -->
    <div
      v-if="selecting"
      class="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t bg-background shadow-[0_-4px_12px_rgb(0_0_0/0.06)] md:bottom-0 md:left-56"
      role="toolbar"
      aria-label="Selected tasks"
      data-testid="task-select-bar"
    >
      <div class="mx-auto max-w-[720px] px-4 py-2">
        <div class="flex items-center gap-2">
          <p class="min-w-0 flex-1 text-sm font-medium" aria-live="polite">
            {{ selectedIds.length ? `${taskCount(selectedIds.length)} selected` : 'Select tasks' }}
          </p>
          <Button variant="ghost" size="sm" :disabled="!visibleTasks.length" @click="toggleAll">
            {{ allSelected ? 'Select none' : 'Select all' }}
          </Button>
          <Button variant="ghost" size="sm" @click="finishSelecting">
            Cancel
          </Button>
        </div>
        <!-- Six equal columns: all actions fit on a phone without sideways scrolling. -->
        <div class="-mx-1 mt-1 grid grid-cols-6 pb-1">
          <Button
            v-for="action in BULK_ACTIONS"
            :key="action.key"
            variant="ghost"
            class="h-14 min-w-0 flex-col gap-1 px-0.5 text-[11px]"
            :class="action.destructive ? 'text-destructive hover:text-destructive' : ''"
            :disabled="!selectedIds.length"
            @click="action.run"
          >
            <component :is="action.icon" class="size-5" aria-hidden="true" />
            {{ action.label }}
          </Button>
        </div>
      </div>
    </div>

    <TaskBulkSheet
      :field="bulkField"
      :options="bulkOptions"
      :count="selectedIds.length"
      :today="today"
      @apply="applyBulk"
      @close="bulkField = null"
    />

    <TaskFiltersSheet
      v-model:open="filtersOpen"
      :sections="filterSections"
      :result-count="visibleTasks.length"
      @set="setFilter"
      @clear="clearFacets"
    />
  </div>
</template>
