<script setup lang="ts">
import { REMINDER_DAY_OPTIONS, REMINDER_HOUR_OPTIONS, reminderDaysLabel, reminderHoursLabel } from '#shared/reminders'
import * as v from 'valibot'
import { LockIcon, Trash2Icon, UsersIcon } from '@lucide/vue'
import type { HouseholdMember } from '~/composables/use-household-members'
import type { TaskListItem } from '~/composables/use-tasks'
import { RECURRENCE_INTERVAL_MAX, RECURRENCE_INTERVAL_MIN, RECURRENCE_UNITS, addDays, type RecurrenceUnit } from '#shared/recurrence'
import { describeSchedule } from '#shared/task-list'
import { fieldErrors } from '#shared/validation/auth'
import {
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
  taskFormSchema,
  taskFormToColumns,
  type TaskFormColumns,
  type TaskFormValues,
} from '#shared/validation/task'

// Task create/edit form (TASKS-007, category/room TASKS-008, history TASKS-010) in a bottom sheet (phone) / dialog (desktop).
const props = defineProps<{
  /** The task being edited; null creates a new one. */
  task: TaskListItem | null
  /** Pre-filled title when opened from quick add ("Add with details"). */
  initialTitle?: string
  members: HouseholdMember[]
  /** Today in the household timezone (`YYYY-MM-DD`). */
  today: string
  /** Household timezone (completion history dates). */
  timezone: string
  /** Saves; resolves to an error message, or null on success. */
  save: (id: string | null, columns: TaskFormColumns) => Promise<string | null>
}>()

const emit = defineEmits<{
  delete: [task: TaskListItem]
  /** A category or room was renamed or deleted: task rows showing its name need a refresh. */
  listsChanged: []
}>()

const categories = useTaskList('task_categories')
const rooms = useTaskList('rooms')

const open = defineModel<boolean>('open', { required: true })

const { settings: reminderSettings } = useReminderSettings()
const { membership } = useMembership()
const userId = computed(() => membership.value?.userId ?? null)

/** Starting "Remind me" for a task without its own timing: on due time if it has a time, else on the due date. */
function defaultRemind(hasTime: boolean): { remindDaysBefore: string, remindHoursBefore: string } {
  return hasTime
    ? {
        remindDaysBefore: '',
        remindHoursBefore: '0',
      }
    : {
        remindDaysBefore: '0',
        remindHoursBefore: '',
      }
}

function initialValues(): TaskFormValues {
  const task = props.task
  return {
    title: task?.title ?? props.initialTitle ?? '',
    description: task?.description ?? '',
    kind: task?.kind ?? 'one_time',
    dueDate: task?.dueDate ?? '',
    dueTime: task?.dueTime ?? '',
    recurrenceInterval: String(task?.recurrenceInterval ?? 1),
    recurrenceUnit: task?.recurrenceUnit ?? 'week',
    assignedTo: task?.assignedTo ?? '',
    // No "Notifications setting" entry for now: a task without its own timing starts on "On due time" (with a time)
    // or "On the due date".
    ...(task?.remindDaysBefore != null || task?.remindHoursBefore != null
      ? {
          remindDaysBefore: task.remindDaysBefore == null ? '' : String(task.remindDaysBefore),
          remindHoursBefore: task.remindHoursBefore == null ? '' : String(task.remindHoursBefore),
        }
      : defaultRemind(Boolean(task?.dueTime))),
    categoryId: task?.categoryId ?? '',
    roomId: task?.roomId ?? '',
    visibility: task?.visibility ?? 'shared',
  }
}

const form = reactive<TaskFormValues>(initialValues())
const errors = ref<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)

// Set while the sheet loads a task: its time is not a user edit, so the time watcher below leaves "Remind me" alone.
let loadingValues = false

// Fresh values every time the sheet opens (new task, or another task to edit).
watch(open, (isOpen) => {
  if (isOpen) {
    const values = initialValues()
    loadingValues = values.dueTime !== form.dueTime
    Object.assign(form, values)
    errors.value = {}
    formError.value = ''
  }
})

const remindOptions = computed(() => {
  const days = new Set<number>(REMINDER_DAY_OPTIONS)
  // The member's default and a value saved earlier always show.
  const defaultDays = reminderSettings.value?.reminderDaysBefore
  if (defaultDays !== undefined) {
    days.add(defaultDays)
  }
  if (props.task?.remindDaysBefore != null) {
    days.add(props.task.remindDaysBefore)
  }
  // With a due time (FB-006): "N hours before" first, then the day choices. Hour values are "h3".
  const hours = new Set<number>(form.dueTime ? REMINDER_HOUR_OPTIONS : [])
  if (form.dueTime && props.task?.remindHoursBefore != null) {
    hours.add(props.task.remindHoursBefore)
  }
  // No "Notifications setting" entry for now (removed at your request, 2026-11-30): only concrete choices.
  return [
    ...[...hours].sort((a, b) => a - b).map(h => ({
      value: `h${h}`,
      label: reminderHoursLabel(h),
    })),
    ...[...days].sort((a, b) => a - b).map(d => ({
      value: String(d),
      label: reminderDaysLabel(d),
    })),
  ]
})

/** One "Remind me" select for both kinds: "h3" = 3 hours before the due time, "2" = 2 days before, "" = default. */
const remindChoice = computed({
  get: () => (form.remindHoursBefore ? `h${form.remindHoursBefore}` : form.remindDaysBefore),
  set: (value: string) => {
    if (value.startsWith('h')) {
      form.remindHoursBefore = value.slice(1)
      form.remindDaysBefore = ''
    } else {
      form.remindHoursBefore = ''
      form.remindDaysBefore = value
    }
  },
})

// Follow the time field: adding a time while "Remind me" is still "On the due date" switches it to "On due time";
// clearing the time turns any hour choice (which needs a time) back into "On the due date".
watch(() => form.dueTime, (time, previous) => {
  if (loadingValues) {
    loadingValues = false
    return
  }
  if (time && !previous && form.remindHoursBefore === '' && form.remindDaysBefore === '0') {
    Object.assign(form, defaultRemind(true))
  } else if (!time && form.remindHoursBefore !== '') {
    Object.assign(form, defaultRemind(false))
  }
})

const isEdit = computed(() => props.task !== null)
const recurring = computed(() => form.kind === 'recurring')

// A repeating task's date is only its next occurrence; completions then schedule the following ones (D10).
// "First due" while setting one up, "Next due" once it already repeats.
const dueLabelText = computed(() => {
  if (!recurring.value) {
    return 'Due date'
  }
  return props.task?.kind === 'recurring' ? 'Next due' : 'First due'
})
const scheduleSummary = computed(() =>
  recurring.value
    ? describeSchedule(form.dueDate, form.recurrenceUnit, Number(form.recurrenceInterval), props.today)
    : null,
)

function setKind(kind: TaskFormValues['kind']) {
  form.kind = kind
  // A repeating task always has a next due date; start from today.
  if (kind === 'recurring' && !form.dueDate) {
    form.dueDate = props.today
  }
  errors.value = {}
}

const UNIT_LABELS: Record<RecurrenceUnit, [string, string]> = {
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
  year: ['year', 'years'],
}
const unitOptions = computed(() => {
  const plural = Number(form.recurrenceInterval) !== 1
  return RECURRENCE_UNITS.map(unit => ({
    value: unit,
    label: UNIT_LABELS[unit][plural ? 1 : 0],
  }))
})

// Private tasks (FB-015, D8): only the creator sees them, so they can only be unassigned or assigned to the creator.
// Only the creator may change who can see a task (the database refuses anyone else), so others do not get the choice.
const isPrivate = computed(() => form.visibility === 'private')
const canChangeVisibility = computed(() => !props.task || props.task.createdBy === userId.value)
const assigneeNote = ref('')

function setVisibility(visibility: TaskFormValues['visibility']) {
  form.visibility = visibility
  assigneeNote.value = ''
  if (visibility === 'private' && form.assignedTo && form.assignedTo !== userId.value) {
    form.assignedTo = ''
    assigneeNote.value = 'Private tasks can only be assigned to you, so the assignee was cleared.'
  }
}

watch(open, (isOpen) => {
  if (isOpen) {
    assigneeNote.value = ''
  }
})

const assigneeOptions = computed(() => [
  {
    value: '',
    label: 'Anyone',
  },
  ...props.members
    .filter(m => !isPrivate.value || m.id === userId.value)
    .map(m => ({
      value: m.id,
      label: m.displayName,
    })),
])

// One-tap dates (speed first): relative to today in the household timezone.
const quickDates = computed(() => [
  {
    label: 'Today',
    value: props.today,
  },
  {
    label: 'Tomorrow',
    value: addDays(props.today, 1),
  },
  {
    label: 'In a week',
    value: addDays(props.today, 7),
  },
])

async function submit() {
  formError.value = ''
  const parsed = v.safeParse(taskFormSchema, form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.issues)
    return
  }
  errors.value = {}
  saving.value = true
  const message = await props.save(props.task?.id ?? null, taskFormToColumns(parsed.output))
  saving.value = false
  if (message) {
    formError.value = message
    return
  }
  open.value = false
}

function remove() {
  if (props.task) {
    open.value = false
    emit('delete', props.task)
  }
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" :title="isEdit ? 'Edit task' : 'New task'" :prevent-auto-focus="isEdit">
    <form class="space-y-4 pb-1" novalidate @submit.prevent="submit">
      <!-- Editing a repeating task: when it was last done (no history list, D40). -->
      <TaskHistory v-if="props.task && props.task.kind === 'recurring'" :task-id="props.task.id" :members="props.members" :timezone="props.timezone" :today="props.today" />

      <FormField
        id="task-title"
        v-model="form.title"
        label="Title"
        required
        placeholder="e.g. Clean AC filters"
        :maxlength="TASK_TITLE_MAX_LENGTH"
        :autofocus="!isEdit"
        :error="errors.title"
      />

      <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Task type">
        <Button type="button" :variant="recurring ? 'ghost' : 'outline'" size="sm" :aria-pressed="!recurring" @click="setKind('one_time')">
          One-time
        </Button>
        <Button type="button" :variant="recurring ? 'outline' : 'ghost'" size="sm" :aria-pressed="recurring" @click="setKind('recurring')">
          Repeats
        </Button>
      </div>

      <fieldset v-if="recurring" class="space-y-2">
        <legend class="mb-2 text-sm font-medium">
          Repeat every<RequiredMark />
        </legend>
        <div class="flex gap-2">
          <label for="task-interval" class="sr-only">Interval</label>
          <Input
            id="task-interval"
            :model-value="form.recurrenceInterval"
            class="w-20"
            type="number"
            inputmode="numeric"
            dir="ltr"
            :min="RECURRENCE_INTERVAL_MIN"
            :max="RECURRENCE_INTERVAL_MAX"
            :aria-invalid="errors.recurrenceInterval ? true : undefined"
            :aria-describedby="errors.recurrenceInterval ? 'task-interval-error' : undefined"
            @update:model-value="form.recurrenceInterval = String($event)"
          />
          <FormSelect id="task-unit" v-model="form.recurrenceUnit" class="flex-1" label="Unit" hide-label :options="unitOptions" />
        </div>
        <p v-if="errors.recurrenceInterval" id="task-interval-error" class="text-xs text-destructive">
          {{ errors.recurrenceInterval }}
        </p>
      </fieldset>

      <div class="space-y-2">
        <FormField
          id="task-due"
          v-model="form.dueDate"
          :label="dueLabelText"
          :required="recurring"
          type="date"
          dir="ltr"
          :error="errors.dueDate"
        />
        <div class="flex flex-wrap gap-1.5">
          <Button
            v-for="quick in quickDates"
            :key="quick.label"
            type="button"
            size="xs"
            :variant="form.dueDate === quick.value ? 'secondary' : 'outline'"
            @click="form.dueDate = quick.value"
          >
            {{ quick.label }}
          </Button>
          <Button v-if="!recurring && form.dueDate" type="button" size="xs" variant="ghost" @click="form.dueDate = ''; form.dueTime = ''">
            No date
          </Button>
        </div>
        <!-- Optional time of day (FB-006): lets the reminder be "N hours before". -->
        <FormField
          v-if="form.dueDate"
          id="task-due-time"
          v-model="form.dueTime"
          label="Time"
          type="time"
          dir="ltr"
          :error="errors.dueTime"
        />
        <p v-if="scheduleSummary" class="pt-0.5 text-xs text-muted-foreground" aria-live="polite">
          {{ scheduleSummary }}
        </p>
      </div>

      <CreatableSelect
        id="task-category"
        v-model="form.categoryId"
        label="Category"
        :options="categories.values.value"
        :create="categories.create"
        :rename="categories.rename"
        :remove="categories.remove"
        delete-hint="Tasks using it keep everything else."
        @changed="emit('listsChanged')"
      />

      <CreatableSelect
        id="task-room"
        v-model="form.roomId"
        label="Room"
        :options="rooms.values.value"
        :create="rooms.create"
        :rename="rooms.rename"
        :remove="rooms.remove"
        delete-hint="Tasks in it keep everything else."
        @changed="emit('listsChanged')"
      />

      <!-- Private tasks (FB-015): only the creator chooses; private ones show under "Private" in the list. -->
      <div v-if="canChangeVisibility" class="space-y-1.5">
        <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Who can see this task">
          <Button type="button" :variant="isPrivate ? 'ghost' : 'outline'" size="sm" :aria-pressed="!isPrivate" @click="setVisibility('shared')">
            <UsersIcon />
            Shared
          </Button>
          <Button type="button" :variant="isPrivate ? 'outline' : 'ghost'" size="sm" :aria-pressed="isPrivate" @click="setVisibility('private')">
            <LockIcon />
            Private
          </Button>
        </div>
        <p class="text-xs text-muted-foreground" aria-live="polite">
          {{ isPrivate ? 'Only you can see this task.' : 'Everyone in the household can see this task.' }}
        </p>
      </div>

      <div class="space-y-1.5">
        <FormSelect id="task-assignee" v-model="form.assignedTo" label="Assigned to" :options="assigneeOptions" :error="errors.assignedTo" />
        <p v-if="assigneeNote" class="text-xs text-muted-foreground" role="status">
          {{ assigneeNote }}
        </p>
      </div>

      <!-- Tasks with a due date (NOTIF-005, NOTIF-012): when to send the reminder; "Default" follows the Notifications page. -->
      <FormSelect
        v-if="form.dueDate"
        id="task-remind"
        v-model="remindChoice"
        label="Remind me"
        :options="remindOptions"
        :error="errors.remindDaysBefore || errors.remindHoursBefore"
      />

      <FormTextarea
        id="task-description"
        v-model="form.description"
        label="Notes"
        :maxlength="TASK_DESCRIPTION_MAX_LENGTH"
        :rows="2"
        :error="errors.description"
      />

      <p v-if="formError" role="alert" class="text-sm text-destructive">
        {{ formError }}
      </p>

      <div class="flex items-center gap-2 pt-1">
        <Button v-if="isEdit" type="button" variant="ghost" class="text-destructive hover:text-destructive" @click="remove">
          <Trash2Icon />
          Delete
        </Button>
        <Button type="submit" class="flex-1" :disabled="saving">
          {{ saving ? 'Saving…' : isEdit ? 'Save' : 'Add task' }}
        </Button>
      </div>
    </form>
  </ResponsiveSheet>
</template>
