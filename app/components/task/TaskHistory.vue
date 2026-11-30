<script setup lang="ts">
import { HistoryIcon } from '@lucide/vue'
import type { HouseholdMember } from '~/composables/use-household-members'
import { describeCompletion, type CompletionTiming } from '#shared/task-list'

// "Last done" of a repeating task (features/TASKS.md §6). No history list (FB-004, D40): only the latest
// completions are kept. RLS shows them to whoever can see the task.
const props = defineProps<{
  taskId: string
  members: HouseholdMember[]
  timezone: string
  today: string
}>()

interface Entry {
  id: string
  completedAt: string
  completedBy: string | null
  dueDateAtCompletion: string | null
}


const supabase = useSupabaseClient()
const entries = ref<Entry[]>([])
const loading = ref(true)
const failed = ref(false)

async function load() {
  loading.value = true
  failed.value = false
  const { data, error } = await supabase
    .from('task_completions')
    .select('id, completed_at, completed_by, due_date_at_completion')
    .eq('task_id', props.taskId)
    .order('completed_at', { ascending: false })
    .limit(1)
  loading.value = false
  if (error) {
    failed.value = true
    return
  }
  entries.value = data.map(row => ({
    id: row.id,
    completedAt: row.completed_at,
    completedBy: row.completed_by,
    dueDateAtCompletion: row.due_date_at_completion,
  }))
}

watch(() => props.taskId, () => {
  void load()
}, { immediate: true })

const names = computed(() => new Map(props.members.map(m => [m.id, m.displayName])))

function who(id: string | null): string {
  return (id && names.value.get(id)) || 'Former member'
}

const described = computed(() =>
  entries.value.map(entry => ({
    ...entry,
    who: who(entry.completedBy),
    ...describeCompletion(entry.completedAt, entry.dueDateAtCompletion, props.timezone, props.today),
  })),
)
const last = computed(() => described.value[0] ?? null)

const TIMING_CLASS: Record<CompletionTiming, string> = {
  early: 'text-muted-foreground',
  on_time: 'text-muted-foreground',
  late: 'text-amber-700 dark:text-amber-400',
}
</script>

<template>
  <section class="rounded-lg bg-muted/60 px-3 py-2.5 text-sm" aria-label="Last done">
    <p v-if="loading" class="text-muted-foreground">
      Loading…
    </p>
    <p v-else-if="failed" class="text-muted-foreground">
      Could not load when it was last done.
    </p>
    <p v-else-if="!last" class="flex items-center gap-2 text-muted-foreground">
      <HistoryIcon class="size-4 shrink-0" aria-hidden="true" />
      Not done yet.
    </p>
    <template v-else>
      <div class="flex items-center gap-2">
        <HistoryIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p class="min-w-0 flex-1">
          Last done <span class="font-medium">{{ last.date }}</span>
          by <span dir="auto">{{ last.who }}</span>
          <span v-if="last.timingText" :class="last.timing ? TIMING_CLASS[last.timing] : ''"> · {{ last.timingText }}</span>
        </p>
      </div>
    </template>
  </section>
</template>
