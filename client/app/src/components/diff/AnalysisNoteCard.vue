<script setup lang="ts">
import type { ResolvedNote } from './group-utils'
import { Markdown } from '@comark/vue'
import CriticalMark from './CriticalMark.vue'

defineProps<{
  note: ResolvedNote
  borderless?: boolean
}>()
</script>

<template>
  <div
    class="flex items-center gap-2 overflow-hidden px-3 py-2 text-left text-sm font-sans"
    :class="[
      note.critical ? 'border-amber-400/30 bg-amber-400/10' : 'border-default bg-default',
      borderless ? '' : 'my-1 border rounded-lg max-w-200',
    ]"
  >
    <CriticalMark v-if="note.critical" class="mt-px text-base" />
    <UIcon v-else name="i-ph-sparkle-duotone" class="mt-px shrink-0 opacity-65" />
    <Suspense>
      <Markdown :value="note.text" class="min-w-0 flex-1" />
    </Suspense>
  </div>
</template>
