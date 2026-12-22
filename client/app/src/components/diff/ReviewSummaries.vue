<script setup lang="ts">
import type { ReviewSummary } from '@pulls.review/core/types'
import { Markdown } from '@comark/vue'
import { ref } from 'vue'
import { t } from '../../i18n'
import { formatTimeAgo } from '../../i18n/time-ago'
import GithubAvatar from '../GithubAvatar.vue'

defineProps<{
  summaries: ReviewSummary[]
}>()

const open = ref(false)

const STATE_DISPLAY = {
  approved: { label: () => t('review.approved'), icon: 'i-ph-check-circle-duotone', tone: 'text-green-600 dark:text-green-400' },
  changes_requested: { label: () => t('review.changesRequested'), icon: 'i-ph-x-circle-duotone', tone: 'text-red-600 dark:text-red-400' },
  commented: { label: () => t('review.commented'), icon: 'i-ph-chat-circle-dots-duotone', tone: 'opacity-65' },
  dismissed: { label: () => t('review.dismissed'), icon: 'i-ph-prohibit', tone: 'opacity-50' },
} as const
</script>

<template>
  <section v-if="summaries.length" class="mx-4 max-w-200 border border-default rounded-lg">
    <button
      type="button"
      class="w-full flex items-center gap-1.5 px-3 py-2 text-sm"
      :aria-expanded="open"
      @click="open = !open"
    >
      <UIcon :name="open ? 'i-ph-caret-down' : 'i-ph-caret-right'" />
      <span class="font-semibold">{{ $t('review.reviews') }}</span>
      <span class="font-mono opacity-50">{{ summaries.length }}</span>
    </button>
    <ul v-if="open" class="border-t border-default divide-y divide-default">
      <li v-for="summary in summaries" :key="summary.id" class="flex flex-col gap-1 px-3 py-2 text-sm">
        <div class="flex items-center gap-2">
          <UIcon :name="STATE_DISPLAY[summary.state].icon" :class="STATE_DISPLAY[summary.state].tone" />
          <GithubAvatar v-if="summary.author" :login="summary.author.login" :avatar-url="summary.author.avatarUrl" :size="16" />
          <span class="font-medium">{{ summary.author?.login ?? 'ghost' }}</span>
          <span class="opacity-65">{{ STATE_DISPLAY[summary.state].label() }}</span>
          <time v-if="summary.submittedAt" :datetime="summary.submittedAt" :title="new Date(summary.submittedAt).toLocaleString()" class="text-xs opacity-65">{{ formatTimeAgo(new Date(summary.submittedAt), 'en') }}</time>
        </div>
        <Suspense v-if="summary.body">
          <Markdown :value="summary.body" class="pl-6 text-sm opacity-65" />
        </Suspense>
      </li>
    </ul>
  </section>
</template>
