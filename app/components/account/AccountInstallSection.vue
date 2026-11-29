<script setup lang="ts">
import { DownloadIcon, ShareIcon } from '@lucide/vue'

// "Install the app" guidance (PWA-001). Hidden in the installed app.
const { state, install } = usePwaInstall()
</script>

<template>
  <section v-if="state !== 'checking' && state !== 'installed'" class="space-y-2" aria-labelledby="install-app-heading">
    <h3 id="install-app-heading" class="text-sm font-medium">
      Install the app
    </h3>
    <template v-if="state === 'prompt'">
      <p class="text-sm text-muted-foreground">
        Open it from your home screen like any other app.
      </p>
      <Button variant="outline" class="w-full" @click="install">
        <DownloadIcon />
        Install
      </Button>
    </template>
    <p v-else-if="state === 'ios'" class="text-sm text-muted-foreground">
      Tap <ShareIcon class="inline size-4 align-text-bottom" aria-hidden="true" /> <span class="font-medium text-foreground">Share</span>,
      then <span class="font-medium text-foreground">Add to Home Screen</span>. Notifications on iPhone only work in the installed app.
    </p>
    <p v-else class="text-sm text-muted-foreground">
      Open your browser menu and choose <span class="font-medium text-foreground">Install app</span> or
      <span class="font-medium text-foreground">Add to Home screen</span>.
    </p>
  </section>
</template>
