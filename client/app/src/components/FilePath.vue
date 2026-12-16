<script setup lang="ts">
import { computed } from 'vue'
import FileIcon from './FileIcon.vue'

const props = withDefaults(defineProps<{
  path: string
  /** Fade the folders so the file name stands out. */
  dim?: boolean
}>(), { dim: true })

const split = computed(() => props.path.lastIndexOf('/') + 1)
</script>

<template>
  <span class="inline-flex min-w-0 max-w-full items-center gap-1 text-sm font-mono">
    <FileIcon :path="path" class="opacity-65" />
    <span class="truncate"><span :class="dim && 'opacity-50'">{{ path.slice(0, split) }}</span>{{ path.slice(split) }}</span>
  </span>
</template>
