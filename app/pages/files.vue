<script setup lang="ts">
import { FolderOpenIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon, XIcon } from '@lucide/vue'
import { DEFAULT_GROUP_LABEL, filterFiles, type GroupFilter } from '#shared/files'

// Files (features/FILES.md): "Add file" (header on desktop, floating button on phones) opens the upload sheet
// (FILES-004); search on description + filename and group chips (FILES-005); newest first; image thumbnails and
// tap → preview (FILES-006), with Edit (description/group; groups managed in the picker, FILES-007) and Delete
// with undo (FILES-008).
// The household's files are all loaded (small list), so searching and filtering happen in the browser, instantly.
const { files, pending, error, refresh, upload, updateFile, deleteFile } = useFiles()
const { values: groups } = useTaskList('file_groups', { reservedName: DEFAULT_GROUP_LABEL })

const { thumbnailOf } = useFileThumbnails(files)

const uploadOpen = ref(false)
const previewOpen = ref(false)
const previewId = ref<string | null>(null)
// Looked up by id so the sheet follows edits and closes if the file disappears (deleted by the other member).
const previewFile = computed(() => files.value.find(f => f.id === previewId.value) ?? null)

const editOpen = ref(false)

function openPreview(id: string) {
  previewId.value = id
  previewOpen.value = true
}

function openEdit() {
  previewOpen.value = false
  editOpen.value = true
}

function removePreviewed() {
  const file = previewFile.value
  if (file) {
    previewOpen.value = false
    deleteFile(file)
  }
}

// The file was deleted (e.g. by the other member, seen on refresh): close its sheets.
watch(previewFile, (file) => {
  if (!file) {
    previewOpen.value = false
    editOpen.value = false
  }
})

const query = ref('')
const groupFilter = ref<GroupFilter>({ kind: 'all' })

const chips = computed<{ key: string, label: string, filter: GroupFilter }[]>(() => [
  {
    key: 'all',
    label: 'All',
    filter: { kind: 'all' },
  },
  {
    key: 'none',
    label: DEFAULT_GROUP_LABEL,
    filter: { kind: 'none' },
  },
  ...groups.value.map(g => ({
    key: g.id,
    label: g.name,
    filter: { kind: 'group', id: g.id } as GroupFilter,
  })),
])

function chipKey(filter: GroupFilter): string {
  return filter.kind === 'group' ? filter.id : filter.kind
}

// A filtered group that was deleted (here or by the other member) falls back to "All".
watch(groups, (list) => {
  const current = groupFilter.value
  if (current.kind === 'group' && !list.some(g => g.id === current.id)) {
    groupFilter.value = { kind: 'all' }
  }
})

const visibleFiles = computed(() => filterFiles(files.value, query.value, groupFilter.value))
const narrowed = computed(() => query.value.trim() !== '' || groupFilter.value.kind !== 'all')

function clearAll() {
  query.value = ''
  groupFilter.value = { kind: 'all' }
}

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

    <div v-if="files.length" class="mb-3 space-y-2">
      <div class="relative">
        <SearchIcon class="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          v-model="query"
          type="search"
          aria-label="Search files"
          placeholder="Search files"
          dir="auto"
          autocomplete="off"
          enterkeyhint="search"
          class="ps-9 pe-9"
        />
        <Button
          v-if="query"
          type="button"
          variant="ghost"
          size="icon-sm"
          class="absolute end-0.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          aria-label="Clear search"
          @click="query = ''"
        >
          <XIcon />
        </Button>
      </div>

      <!-- Group chips: one row, scrolls sideways on phones. -->
      <div class="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="Filter by group">
        <Button
          v-for="chip in chips"
          :key="chip.key"
          type="button"
          size="sm"
          class="shrink-0 rounded-full"
          :variant="chipKey(groupFilter) === chip.key ? 'default' : 'outline'"
          :aria-pressed="chipKey(groupFilter) === chip.key"
          @click="groupFilter = chip.filter"
        >
          <span dir="auto">{{ chip.label }}</span>
        </Button>
      </div>
    </div>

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

    <EmptyState v-else-if="!visibleFiles.length" title="No matching files" description="Try other words or another group.">
      <SearchIcon />
      <template v-if="narrowed" #action>
        <Button variant="outline" size="sm" @click="clearAll">
          Clear search and filter
        </Button>
      </template>
    </EmptyState>

    <ul v-else aria-label="Files" class="overflow-hidden rounded-lg border border-foreground/20 bg-card shadow-xs">
      <FileRow
        v-for="file in visibleFiles"
        :key="file.id"
        :file="file"
        :thumbnail="thumbnailOf(file)"
        @open="openPreview(file.id)"
      />
    </ul>

    <FilePreviewSheet v-model:open="previewOpen" :file="previewFile">
      <template #actions>
        <div class="flex gap-2">
          <Button type="button" variant="ghost" class="flex-1" @click="openEdit">
            <PencilIcon />
            Edit
          </Button>
          <Button type="button" variant="ghost" class="flex-1 text-destructive hover:text-destructive" @click="removePreviewed">
            <Trash2Icon />
            Delete
          </Button>
        </div>
      </template>
    </FilePreviewSheet>

    <FileEditSheet v-model:open="editOpen" :file="previewFile" :save="updateFile" @groups-changed="refresh()" />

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
