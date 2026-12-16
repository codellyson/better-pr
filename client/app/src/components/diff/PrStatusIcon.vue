<script setup lang="ts">
import type { PullRequestState } from '@pulls.review/core/types'

defineProps<{
  state: PullRequestState
}>()

// GitHub itself uses the same pull-request glyph for open/draft/closed (color-coded)
// and a distinct merge glyph only for `merged`.
const ICON: Record<PullRequestState, string> = {
  open: 'i-ph-git-pull-request-duotone',
  draft: 'i-ph-git-pull-request-duotone',
  closed: 'i-ph-git-pull-request-duotone',
  merged: 'i-ph-git-merge-duotone',
}

const COLOR_CLASS: Record<PullRequestState, string> = {
  open: 'text-success',
  draft: 'text-gray-500',
  closed: 'text-error',
  merged: 'text-purple-500',
}
</script>

<template>
  <UIcon :name="ICON[state]" :class="COLOR_CLASS[state]" class="shrink-0 text-lg" :title="$t(`prState.${state}`)" />
</template>
