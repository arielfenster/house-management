<script setup lang="ts">
import * as v from 'valibot'
import { CheckIcon } from '@lucide/vue'

// A name edited in place in the account sheet (FB-007 your name, FB-008 the household's): the field, and a Save button
// once it differs from the saved value. Enter saves; Esc puts the saved value back (and otherwise closes the sheet).
const props = defineProps<{
  id: string
  label: string
  /** The saved value. */
  value: string
  schema: v.GenericSchema<string, string>
  maxLength: number
  /** Saves the cleaned name; resolves to an error message, or null. */
  save: (name: string) => Promise<string | null>
}>()

const draft = ref(props.value)
const error = ref('')
const saving = ref(false)

watch(() => props.value, (value) => {
  draft.value = value
})

const changed = computed(() => draft.value.trim() !== props.value)

async function submit() {
  if (!changed.value || saving.value) {
    return
  }
  const parsed = v.safeParse(props.schema, draft.value)
  if (!parsed.success) {
    error.value = parsed.issues[0]?.message ?? 'Enter a name.'
    return
  }
  saving.value = true
  const message = await props.save(parsed.output)
  saving.value = false
  if (message) {
    error.value = message
    return
  }
  draft.value = parsed.output
}

/** Esc with an unsaved change restores the saved value; with none it is left to the sheet (closes it). */
function onEscape(event: KeyboardEvent) {
  if (!changed.value && !error.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  draft.value = props.value
  error.value = ''
}
</script>

<template>
  <form class="space-y-2" novalidate @submit.prevent="submit" @keydown.esc="onEscape">
    <label :for="props.id" class="block text-sm font-medium">{{ props.label }}</label>
    <div class="flex gap-2">
      <Input
        :id="props.id"
        v-model="draft"
        class="h-10 min-w-0 flex-1"
        dir="auto"
        autocomplete="off"
        enterkeyhint="done"
        :maxlength="props.maxLength"
        :aria-invalid="error ? true : undefined"
        :aria-describedby="error ? `${props.id}-error` : undefined"
        @update:model-value="error = ''"
      />
      <Button v-if="changed" type="submit" class="h-10" :disabled="saving">
        <CheckIcon />
        {{ saving ? 'Saving…' : 'Save' }}
      </Button>
    </div>
    <p v-if="error" :id="`${props.id}-error`" class="text-sm text-destructive" role="alert">
      {{ error }}
    </p>
  </form>
</template>
