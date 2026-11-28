<script setup lang="ts">
import { CameraIcon, FileIcon, ImageIcon, PaperclipIcon, XIcon } from '@lucide/vue'
import { formatFileSize } from '#shared/files'
import type { GiftCardAttachment } from '~/composables/use-gift-cards'

// The card's one attachment in the form: the newly picked file, else the saved one, else "Choose file / Take photo".
const props = defineProps<{
  picked: File | null
  existing: GiftCardAttachment | null
  disabled?: boolean
}>()

const emit = defineEmits<{
  choose: []
  camera: []
  clear: []
}>()

const shown = computed(() => {
  if (props.picked) {
    return {
      name: props.picked.name,
      size: props.picked.size,
      isImage: props.picked.type.startsWith('image/') || /\.(heic|heif)$/i.test(props.picked.name),
    }
  }
  if (props.existing) {
    return {
      name: props.existing.name,
      size: props.existing.sizeBytes,
      isImage: props.existing.mimeType.startsWith('image/'),
    }
  }
  return null
})
</script>

<template>
  <div v-if="shown" class="flex items-center gap-3 rounded-md border border-foreground/15 p-3">
    <component :is="shown.isImage ? ImageIcon : FileIcon" class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium" dir="auto">
        {{ shown.name }}
      </p>
      <p class="text-xs text-muted-foreground">
        {{ formatFileSize(shown.size) }}{{ props.picked && props.existing ? ' · replaces the current file' : '' }}
      </p>
    </div>
    <Button type="button" variant="ghost" size="sm" :disabled="props.disabled" @click="emit('choose')">
      Replace
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" :disabled="props.disabled" aria-label="Remove file" @click="emit('clear')">
      <XIcon />
    </Button>
  </div>
  <div v-else class="grid grid-cols-2 gap-2">
    <Button type="button" variant="outline" class="h-16 flex-col gap-1" :disabled="props.disabled" @click="emit('choose')">
      <PaperclipIcon class="size-5" />
      Choose file
    </Button>
    <Button type="button" variant="outline" class="h-16 flex-col gap-1" :disabled="props.disabled" @click="emit('camera')">
      <CameraIcon class="size-5" />
      Take photo
    </Button>
  </div>
</template>
