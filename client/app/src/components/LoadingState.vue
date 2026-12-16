<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <div class="flex flex-col items-center gap-3 text-sm text-muted" role="status">
    <UIcon name="i-ph-spinner-duotone" class="size-6 animate-spin" />
    {{ text }}
  </div>
</template>
