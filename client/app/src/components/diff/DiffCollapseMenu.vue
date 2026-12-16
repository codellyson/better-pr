<script setup lang="ts">
import type { FileChange } from '@pulls.review/core/types'
import type { DiffsStore } from '../../stores/types'
import { inject } from 'vue'
import { t } from '../../i18n'
import { fileCollapseKey } from './file-collapse'
import { reviewStatus } from './review-status'
import { isTestFile } from './test-files'

const props = defineProps<{
  store: DiffsStore
}>()

const collapseState = inject(fileCollapseKey)!

const actions = [
  { label: t('file.expandAll'), icon: 'i-ph-arrows-out-line-vertical-duotone', collapse: false, applies: () => true },
  { label: t('file.collapseAll'), icon: 'i-ph-arrows-in-line-vertical-duotone', collapse: true, applies: () => true },
  { label: t('file.collapseReviewed'), icon: 'i-ph-check-square-duotone', collapse: true, applies: (file: FileChange) => reviewStatus(props.store, file) === 'reviewed' },
  { label: t('file.collapseTests'), icon: 'i-ph-flask-duotone', collapse: true, applies: (file: FileChange) => isTestFile(file.path) },
] as const

function run(action: typeof actions[number]) {
  for (const file of props.store.diff?.files ?? []) {
    if (action.applies(file))
      collapseState.set(file.sha, action.collapse)
  }
}
</script>

<template>
  <UDropdownMenu
    :items="actions.map(action => ({ label: action.label, icon: action.icon, onSelect: () => run(action) }))"
    :content="{ align: 'end' }"
  >
    <UButton icon="i-ph-caret-up-down-duotone" color="neutral" variant="ghost" :aria-label="$t('file.collapseMenu')" :title="$t('file.collapseMenu')" />
  </UDropdownMenu>
</template>
