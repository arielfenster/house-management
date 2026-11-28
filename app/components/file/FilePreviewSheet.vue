<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { DownloadIcon, ExternalLinkIcon, FileIcon } from '@lucide/vue'
import type { FileItem } from '~/composables/use-files'
import { DEFAULT_GROUP_LABEL, formatFileSize } from '#shared/files'

// Preview (FILES-006, features/FILES.md §6): images inline; PDFs in an in-page viewer on desktop (phone browsers
// show only the first page of an embedded PDF, so phones open it in the native viewer); other types: open/download.
// URLs are signed when the sheet opens, as the user, and expire after a few minutes.
const props = defineProps<{
  file: FileItem | null
}>()

const open = defineModel<boolean>('open', { required: true })

const isDesktop = useMediaQuery('(min-width: 768px)')
const { signFileUrl } = useFileUrl()

const viewUrl = ref<string | null>(null)
const loadError = ref(false)
const imageFailed = ref(false)
const loading = ref(false)

const isImage = computed(() => props.file?.mimeType.startsWith('image/') ?? false)
const isPdf = computed(() => props.file?.mimeType === 'application/pdf')
const title = computed(() => props.file?.description || props.file?.originalName || 'File')
const date = computed(() =>
  props.file ? new Date(props.file.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '',
)

watch([open, () => props.file?.id], async ([isOpen]) => {
  viewUrl.value = null
  loadError.value = false
  imageFailed.value = false
  if (!isOpen || !props.file) {
    return
  }
  loading.value = true
  const file = props.file
  const url = await signFileUrl(file)
  // Another file may have been opened meanwhile.
  if (props.file?.id !== file.id) {
    return
  }
  loading.value = false
  viewUrl.value = url
  loadError.value = url === null
}, { immediate: true })

async function download() {
  if (!props.file) {
    return
  }
  const url = await signFileUrl(props.file, { download: true })
  if (!url) {
    loadError.value = true
    return
  }
  window.location.assign(url)
}
</script>

<template>
  <ResponsiveSheet v-model:open="open" :title="title" prevent-auto-focus>
    <div v-if="props.file" class="space-y-4 pb-1">
      <p class="text-xs text-muted-foreground">
        <span dir="auto">{{ props.file.originalName }}</span>
        · {{ formatFileSize(props.file.sizeBytes) }} · {{ date }} ·
        <span dir="auto">{{ props.file.groupName ?? DEFAULT_GROUP_LABEL }}</span>
      </p>

      <div v-if="loading" class="h-48 animate-pulse rounded-md bg-muted" aria-busy="true" aria-label="Loading preview" />

      <p v-else-if="loadError" role="alert" class="rounded-md bg-muted p-4 text-sm text-muted-foreground">
        Could not load this file. Please try again.
      </p>

      <template v-else-if="viewUrl">
        <img
          v-if="isImage && !imageFailed"
          :src="viewUrl"
          :alt="title"
          class="max-h-[60dvh] w-full rounded-md bg-muted object-contain"
          @error="imageFailed = true"
        >
        <iframe
          v-else-if="isPdf && isDesktop"
          :src="viewUrl"
          :title="title"
          class="h-[60dvh] w-full rounded-md border border-foreground/15"
        />
        <div v-else class="flex flex-col items-center gap-2 rounded-md bg-muted px-4 py-8 text-center text-sm text-muted-foreground">
          <FileIcon class="size-8" aria-hidden="true" />
          <!-- HEIC shows in Safari only; elsewhere the image cannot be decoded. -->
          {{ isImage ? 'This browser cannot show this image.' : 'No preview for this file type.' }}
        </div>
      </template>

      <div class="flex gap-2">
        <Button v-if="viewUrl" as="a" :href="viewUrl" target="_blank" rel="noopener" variant="outline" class="flex-1">
          <ExternalLinkIcon />
          Open
        </Button>
        <Button type="button" variant="outline" class="flex-1" @click="download">
          <DownloadIcon />
          Download
        </Button>
      </div>
      <slot name="actions" />
    </div>
  </ResponsiveSheet>
</template>
