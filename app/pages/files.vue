<script setup lang="ts">
import { FolderOpenIcon, PlusIcon } from '@lucide/vue'

// Files (features/FILES.md): "Add file" (header on desktop, floating button on phones) opens the upload sheet
// (FILES-004); newest first.
const { files, pending, error, refresh, upload } = useFiles()

const uploadOpen = ref(false)

const loading = computed(() => pending.value && !files.value.length)
</script>

<template>
  <div class="pb-20 md:pb-0">
    <!-- pb-20 (phones): room under the list for the floating "Add file" button. -->
    <PageHeader title="Files">
      <template #actions>
        <Button size="sm" class="hidden md:inline-flex" @click="uploadOpen = true">
          <PlusIcon />
          Add file
        </Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="rounded-lg border border-foreground/20 bg-card shadow-xs" aria-busy="true" aria-label="Loading files">
      <div v-for="i in 5" :key="i" class="flex h-15 items-center gap-3 border-b border-foreground/10 px-4 last:border-b-0">
        <div class="size-10 rounded-md bg-muted" />
        <div class="h-3 flex-1 rounded bg-muted" :style="{ maxWidth: `${40 + ((i * 17) % 45)}%` }" />
      </div>
    </div>

    <div v-else-if="error" class="py-12 text-center text-sm text-muted-foreground" role="alert">
      Could not load your files.
      <Button variant="link" size="sm" @click="refresh()">
        Try again
      </Button>
    </div>

    <EmptyState
      v-else-if="!files.length"
      title="No files yet"
      description="Keep receipts, manuals and warranties here. Snap a photo or pick a file."
    >
      <FolderOpenIcon />
    </EmptyState>

    <ul v-else aria-label="Files" class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs">
      <FileRow v-for="file in files" :key="file.id" :file="file" />
    </ul>

    <FileUploadSheet v-model:open="uploadOpen" :upload="upload" @groups-changed="refresh()" />

    <!-- Phones: floating "Add file" button, bottom right just above the nav bar. -->
    <Button
      class="fixed end-4 bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] z-30 h-14 gap-2 rounded-full px-5 text-base shadow-lg md:hidden"
      @click="uploadOpen = true"
    >
      <PlusIcon class="size-5" />
      Add file
    </Button>
  </div>
</template>
