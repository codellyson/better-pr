<script setup lang="ts">
import type { FileChangeStatus } from '@pulls.review/core/types'

defineProps<{
  status: FileChangeStatus
}>()

const LETTER: Record<FileChangeStatus, string> = {
  added: 'A',
  removed: 'D',
  modified: 'M',
  renamed: 'R',
  copied: 'C',
}

const COLOR_CLASS: Record<FileChangeStatus, string> = {
  added: 'text-success bg-success/10',
  removed: 'text-error bg-error/10',
  modified: 'text-warning bg-warning/10',
  renamed: 'text-blue-500 bg-blue-500/10',
  copied: 'text-blue-500 bg-blue-500/10',
}
</script>

<template>
  <span
    class="w-4 inline-flex shrink-0 items-center justify-center rounded text-xs font-mono"
    :class="COLOR_CLASS[status]"
    :title="$t(`fileStatus.${status}`)"
  >{{ LETTER[status] }}</span>
</template>
