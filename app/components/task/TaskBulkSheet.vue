<script setup lang="ts">
import { addInterval } from '#shared/recurrence'
import type { BulkField } from '#shared/task-bulk'
import { taskCount } from '#shared/task-bulk'

// Multi-select edit (FB-005, D41): pick the one value to set on every selected task. Choices apply at once (one tap);
// the due date has quick picks and a date field.
export interface BulkOption {
  value: string | null
  label: string
}

const props = defineProps<{
  /** The field being set; the sheet is open while it is not null. */
  field: BulkField | null
  /** Choices for assignee / category / room (including the empty choice). */
  options: BulkOption[]
  count: number
  today: string
}>()

const emit = defineEmits<{
  apply: [value: string | null]
  close: []
}>()

const TITLES: Record<BulkField, string> = {
  assignedTo: 'Assign to',
  categoryId: 'Set category',
  roomId: 'Set room',
  dueDate: 'Set due date',
}

const open = computed({
  get: () => props.field !== null,
  set: (value: boolean) => {
    if (!value) {
      emit('close')
    }
  },
})

const date = ref('')
watch(() => props.field, () => {
  date.value = props.today
})

const quickDates = computed(() => [
  {
    label: 'Today',
    value: props.today,
  },
  {
    label: 'Tomorrow',
    value: addInterval(props.today, 'day', 1),
  },
  {
    label: 'In a week',
    value: addInterval(props.today, 'week', 1),
  },
])

const chipClass = 'inline-flex h-10 items-center rounded-full border border-foreground/20 bg-background px-4 text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50'
</script>

<template>
  <ResponsiveSheet
    v-model:open="open"
    :title="props.field ? TITLES[props.field] : ''"
    :description="`For ${taskCount(props.count)}.`"
    prevent-auto-focus
  >
    <div class="space-y-4 pb-1">
      <template v-if="props.field === 'dueDate'">
        <div class="flex flex-wrap gap-2">
          <button v-for="quick in quickDates" :key="quick.label" type="button" :class="chipClass" @click="emit('apply', quick.value)">
            {{ quick.label }}
          </button>
        </div>
        <form class="flex items-end gap-2" @submit.prevent="date && emit('apply', date)">
          <div class="min-w-0 flex-1 space-y-2">
            <label for="bulk-due-date" class="block text-sm font-medium">Date</label>
            <Input id="bulk-due-date" v-model="date" type="date" class="h-10" />
          </div>
          <Button type="submit" class="h-10" :disabled="!date">
            Set
          </Button>
        </form>
      </template>
      <div v-else class="flex flex-wrap gap-2" role="group" :aria-label="props.field ? TITLES[props.field] : undefined">
        <button
          v-for="option in props.options"
          :key="option.value ?? 'none'"
          type="button"
          :class="chipClass"
          @click="emit('apply', option.value)"
        >
          <span dir="auto">{{ option.label }}</span>
        </button>
      </div>
    </div>
  </ResponsiveSheet>
</template>
