<script setup lang="ts">
import * as v from 'valibot'
import { CameraIcon, FileIcon, PaperclipIcon } from '@lucide/vue'
import type { UploadInput } from '~/composables/use-files'
import { DEFAULT_GROUP_LABEL, FILE_ACCEPT, FILE_DESCRIPTION_MAX, checkFile, formatFileSize } from '#shared/files'
import { fieldErrors } from '#shared/validation/auth'
import { fileFormSchema, fileFormToColumns, type FileFormValues } from '#shared/validation/files'

// Upload (FILES-004, features/FILES.md §5): choose a file or take a photo → description → group
// (default "General files", creatable) → Save. Progress while sending; a failure keeps the form for a retry.
const props = defineProps<{
  upload: (input: UploadInput) => Promise<string | null>
}>()

const emit = defineEmits<{
  /** A group was renamed or deleted: rows showing its name need a refresh. */
  groupsChanged: []
}>()

const open = defineModel<boolean>('open', { required: true })

const groups = useTaskList('file_groups', { reservedName: DEFAULT_GROUP_LABEL })

const file = ref<File | null>(null)
const mimeType = ref('')
const form = reactive<FileFormValues>({ description: '', groupId: '' })
const errors = ref<Record<string, string>>({})
const fileError = ref('')
const formError = ref('')
const saving = ref(false)
const progress = ref(0)

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const cameraInput = useTemplateRef<HTMLInputElement>('cameraInput')

watch(open, (isOpen) => {
  if (isOpen) {
    file.value = null
    mimeType.value = ''
    Object.assign(form, { description: '', groupId: '' })
    errors.value = {}
    fileError.value = ''
    formError.value = ''
    progress.value = 0
  }
})

function onPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  // Reset so picking the same file again still fires `change`.
  input.value = ''
  if (!picked) {
    return
  }
  formError.value = ''
  const check = checkFile(picked)
  if (!check.ok) {
    file.value = null
    fileError.value = check.error
    return
  }
  file.value = picked
  mimeType.value = check.mimeType
  fileError.value = ''
}

async function submit() {
  formError.value = ''
  if (!file.value) {
    fileError.value = 'Choose a file or take a photo.'
    return
  }
  const parsed = v.safeParse(fileFormSchema, form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.issues)
    return
  }
  errors.value = {}
  saving.value = true
  progress.value = 0
  const message = await props.upload({
    file: file.value,
    mimeType: mimeType.value,
    columns: fileFormToColumns(parsed.output),
    onProgress: (fraction) => {
      progress.value = fraction
    },
  })
  saving.value = false
  if (message) {
    formError.value = message
    return
  }
  open.value = false
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" title="Add a file" prevent-auto-focus>
    <form class="space-y-4 pb-1" novalidate @submit.prevent="submit">
      <input ref="fileInput" type="file" class="hidden" :accept="FILE_ACCEPT" @change="onPicked">
      <!-- capture: opens the rear camera on phones; desktop browsers fall back to a file picker. -->
      <input ref="cameraInput" type="file" class="hidden" accept="image/*" capture="environment" @change="onPicked">

      <!-- -mb-2: 8 px label gap (docs/05) inside the form's space-y-4. -->
      <p class="-mb-2 text-sm font-medium">
        File<RequiredMark />
      </p>
      <div v-if="file" class="flex items-center gap-3 rounded-md border border-foreground/15 p-3">
        <FileIcon class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium" dir="auto">
            {{ file.name }}
          </p>
          <p class="text-xs text-muted-foreground">
            {{ formatFileSize(file.size) }}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" :disabled="saving" @click="fileInput?.click()">
          Change
        </Button>
      </div>

      <div v-else class="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" class="h-20 flex-col gap-1.5" @click="fileInput?.click()">
          <PaperclipIcon class="size-5" />
          Choose file
        </Button>
        <Button type="button" variant="outline" class="h-20 flex-col gap-1.5" @click="cameraInput?.click()">
          <CameraIcon class="size-5" />
          Take photo
        </Button>
      </div>
      <p v-if="fileError" role="alert" class="-mt-2 text-xs text-destructive">
        {{ fileError }}
      </p>

      <FormField
        id="file-description"
        v-model="form.description"
        label="Description"
        placeholder="e.g. Dishwasher receipt"
        :maxlength="FILE_DESCRIPTION_MAX"
        :error="errors.description"
      />

      <CreatableSelect
        id="file-group"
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

      <div v-if="saving" class="space-y-1" aria-live="polite">
        <div
          class="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Upload progress"
          :aria-valuenow="Math.round(progress * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="h-full bg-primary transition-[width]" :style="{ width: `${Math.round(progress * 100)}%` }" />
        </div>
        <p class="text-xs text-muted-foreground">
          {{ progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : 'Saving…' }}
        </p>
      </div>

      <p v-if="formError" role="alert" class="text-sm text-destructive">
        {{ formError }}
      </p>

      <Button type="submit" class="w-full" :disabled="saving">
        {{ saving ? 'Uploading…' : formError ? 'Try again' : 'Save' }}
      </Button>
    </form>
  </ResponsiveSheet>
</template>
