<script setup lang="ts">
import type { FileChange } from '@pulls.review/core/types'
import type { DiffsStoreReviews } from '../../stores/types'
import { computed } from 'vue'
import ReviewThreadCard from './ReviewThreadCard.vue'

const props = defineProps<{
  reviews: DiffsStoreReviews
  files: FileChange[]
}>()

/** What no file can show: comments on the request as a whole, and open ones whose line has since gone. */
const threads = computed(() => {
  const paths = new Set(props.files.map(file => file.path))
  return props.reviews.threads.filter(thread => thread.resolved !== true
    && (thread.line === undefined || thread.outdated || !paths.has(thread.path))
    && (props.reviews.showThreads || thread.pending))
})
</script>

<template>
  <section v-if="threads.length" :aria-label="$t('review.comments')" class="flex flex-col gap-1 px-4">
    <h2 class="text-sm font-semibold">
      {{ $t('review.comments') }} <span class="font-mono opacity-50">{{ threads.length }}</span>
    </h2>
    <div v-for="thread in threads" :key="thread.rootId">
      <p v-if="thread.path" class="pt-1 text-xs text-muted">
        <span class="font-mono">{{ thread.path }}</span> <template v-if="thread.outdated && !thread.pending">{{ $t('review.earlierVersion') }}</template>
      </p>
      <ReviewThreadCard :thread="thread" :reviews="reviews" />
    </div>
  </section>
</template>
