<script setup lang="ts">
import * as v from 'valibot'
import type { FileItem } from '~/composables/use-files'
import { DEFAULT_GROUP_LABEL, FILE_DESCRIPTION_MAX } from '#shared/files'
import { fieldErrors } from '#shared/validation/auth'
import { fileFormSchema, fileFormToColumns, type FileFormColumns, type FileFormValues } from '#shared/validation/files'

// Edit a file's description and group (FILES-007). Groups are created, renamed and deleted from the group picker;
// deleting one moves its files to "General files" (D25).
const props = defineProps<{
  file: FileItem | null
  save: (id: string, columns: FileFormColumns) => Promise<string | null>
}>()

const emit = defineEmits<{
  /** A group was renamed or deleted: rows showing its name need a refresh. */
  groupsChanged: []
}>()

const open = defineModel<boolean>('open', { required: true })

const groups = useTaskList('file_groups', { reservedName: DEFAULT_GROUP_LABEL })

const form = reactive<FileFormValues>({ description: '', groupId: '' })
const errors = ref<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)

watch(open, (isOpen) => {
  if (isOpen && props.file) {
    Object.assign(form, { description: props.file.description, groupId: props.file.groupId ?? '' })
    errors.value = {}
    formError.value = ''
  }
})

async function submit() {
  if (!props.file) {
    return
  }
  formError.value = ''
  const parsed = v.safeParse(fileFormSchema, form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.issues)
    return
  }
  errors.value = {}
  saving.value = true
  const message = await props.save(props.file.id, fileFormToColumns(parsed.output))
  saving.value = false
  if (message) {
    formError.value = message
    return
  }
  open.value = false
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" title="Edit file" prevent-auto-focus>
    <form v-if="props.file" class="space-y-4 pb-1" novalidate @submit.prevent="submit">
      <p class="truncate text-xs text-muted-foreground" dir="auto">
        {{ props.file.originalName }}
      </p>

      <FormField
        id="file-edit-description"
        v-model="form.description"
        label="Description"
        placeholder="e.g. Dishwasher receipt"
        :maxlength="FILE_DESCRIPTION_MAX"
        :error="errors.description"
      />

      <CreatableSelect
        id="file-edit-group"
        v-model="form.groupId"
        label="Group"
        :none-label="DEFAULT_GROUP_LABEL"
        :options="groups.values.value"
        :create="groups.create"
        :rename="groups.rename"
        :remove="groups.remove"
        :delete-hint="`Its files move to ${DEFAULT_GROUP_LABEL}.`"
        @changed="emit('groupsChanged')"
      />

      <p v-if="formError" role="alert" class="text-sm text-destructive">
        {{ formError }}
      </p>

      <Button type="submit" class="w-full" :disabled="saving">
        {{ saving ? 'Saving…' : 'Save' }}
      </Button>
    </form>
  </ResponsiveSheet>
</template>
