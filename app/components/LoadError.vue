<script setup lang="ts">
import { useOnline } from '@vueuse/core'
import { CloudOffIcon, TriangleAlertIcon } from '@lucide/vue'

// A list or section that failed to load (PWA-003): says why (offline or not), offers "Try again", and retries by
// itself when the connection comes back.
const props = defineProps<{
  /** What failed, as in "Could not load {what}." (e.g. "your tasks"). */
  what: string
}>()
const emit = defineEmits<{
  retry: []
}>()

const online = useOnline()
watch(online, (isOnline, wasOnline) => {
  if (isOnline && !wasOnline) {
    emit('retry')
  }
})
</script>

<template>
  <div class="flex flex-col items-center gap-2 py-12 text-center" role="alert">
    <div class="mb-1 grid size-12 place-items-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
      <CloudOffIcon v-if="!online" aria-hidden="true" />
      <TriangleAlertIcon v-else aria-hidden="true" />
    </div>
    <p class="text-sm font-medium">
      {{ online ? `Could not load ${props.what}.` : 'You’re offline.' }}
    </p>
    <p class="max-w-xs text-sm text-muted-foreground">
      {{ online ? 'Check your connection and try again.' : `We’ll load ${props.what} when you’re back online.` }}
    </p>
    <Button variant="outline" size="sm" class="mt-2" @click="emit('retry')">
      Try again
    </Button>
  </div>
</template>
