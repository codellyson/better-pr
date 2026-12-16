<script setup lang="ts">
defineOptions({ inheritAttrs: false })

defineProps<{
  icon: string
  /** Names the button for screen readers, and shows as its tooltip. */
  label: string
  compact?: boolean
  loading?: boolean
}>()
</script>

<template>
  <UTooltip :text="label" ignore-non-keyboard-focus>
    <UButton v-bind="$attrs" :icon="icon" :aria-label="label" :loading="loading" :size="compact ? 'xs' : 'md'" color="neutral" variant="ghost" />
  </UTooltip>
</template>
