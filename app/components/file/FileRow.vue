<script setup lang="ts">
import { FileIcon, FileSpreadsheetIcon, FileTextIcon, ImageIcon } from '@lucide/vue'
import type { FileItem } from '~/composables/use-files'
import { DEFAULT_GROUP_LABEL, formatFileSize } from '#shared/files'

// Compact row (features/FILES.md §6): thumbnail for images (icon otherwise), description primary (filename when there is none),
// filename + date + group secondary.
const props = defineProps<{
  file: FileItem
  /** Signed URL of an image thumbnail (FILES-006); null shows the type icon. */
  thumbnail?: string | null
}>()

// HEIC and broken images: fall back to the icon.
const thumbnailFailed = ref(false)
watch(() => props.thumbnail, () => {
  thumbnailFailed.value = false
})

const emit = defineEmits<{
  open: []
}>()

const icon = computed(() => {
  const type = props.file.mimeType
  if (type.startsWith('image/')) {
    return ImageIcon
  }
  if (type === 'application/pdf' || type.startsWith('text/') || type.includes('word')) {
    return FileTextIcon
  }
  if (type.includes('excel') || type.includes('spreadsheet')) {
    return FileSpreadsheetIcon
  }
  return FileIcon
})

const title = computed(() => props.file.description || props.file.originalName)
const date = computed(() => new Date(props.file.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))
</script>

<template>
  <li class="border-b border-foreground/10 last:border-b-0">
    <button type="button" class="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none" @click="emit('open')">
      <span class="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground">
        <img
          v-if="props.thumbnail && !thumbnailFailed"
          :src="props.thumbnail"
          alt=""
          loading="lazy"
          decoding="async"
          class="size-full object-cover"
          @error="thumbnailFailed = true"
        >
        <component :is="icon" v-else class="size-5" aria-hidden="true" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-medium" dir="auto">{{ title }}</span>
        <span class="flex min-w-0 gap-1 text-xs text-muted-foreground">
          <span v-if="props.file.description" class="min-w-0 truncate" dir="auto">{{ props.file.originalName }}</span>
          <span v-if="props.file.description" aria-hidden="true">·</span>
          <span class="shrink-0">{{ date }}</span>
          <span aria-hidden="true">·</span>
          <span class="shrink-0 truncate" dir="auto">{{ props.file.groupName ?? DEFAULT_GROUP_LABEL }}</span>
          <span class="sr-only">, {{ formatFileSize(props.file.sizeBytes) }}</span>
        </span>
      </span>
    </button>
  </li>
</template>
