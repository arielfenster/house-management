<script setup lang="ts">
// Loading placeholder shaped like the page's list box (PWA-003): same border, row height and leading element,
// so nothing jumps when the rows arrive. Pulses unless the user prefers reduced motion.
const props = withDefaults(defineProps<{
  label: string
  rows?: number
  /** Row height class matching the real rows (e.g. `h-14`). */
  rowClass?: string
  leading?: 'circle' | 'checkbox' | 'thumb' | 'none'
  /** A short value at the end of the row (due date, balance). */
  trailing?: boolean
}>(), {
  rows: 5,
  rowClass: 'h-14 px-4',
  leading: 'none',
  trailing: false,
})

const LEADING_CLASS = {
  circle: 'size-5 rounded-full',
  checkbox: 'size-5 rounded-[5px]',
  thumb: 'size-10 rounded-md',
  none: '',
} as const
</script>

<template>
  <div
    class="rounded-lg border border-foreground/20 bg-card shadow-xs motion-safe:animate-pulse"
    role="status"
    aria-busy="true"
    :aria-label="props.label"
  >
    <div
      v-for="i in props.rows"
      :key="i"
      class="flex items-center gap-3 border-b border-foreground/10 last:border-b-0"
      :class="props.rowClass"
    >
      <div v-if="props.leading !== 'none'" class="shrink-0 bg-muted" :class="LEADING_CLASS[props.leading]" />
      <div class="h-3 flex-1 rounded bg-muted" :style="{ maxWidth: `${35 + ((i * 17) % 45)}%` }" />
      <div v-if="props.trailing" class="ms-auto h-3 w-14 shrink-0 rounded bg-muted" />
    </div>
  </div>
</template>
