<script setup lang="ts">
// Required-field marker after a label (docs/05-UI-UX-GUIDELINES.md "Forms"): a small red asterisk. Hidden from
// screen readers, which get `aria-required` on the control instead. Optional fields have no marker.
</script>

<template>
  <span class="ms-0.5 text-destructive" aria-hidden="true">*</span>
</template>
