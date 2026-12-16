<script setup lang="ts">
import type { DiffsStore } from '../../stores/types'
import { computed } from 'vue'
import { scrollToFile } from '../../composables/scrollToFile'
import AppModal from '../AppModal.vue'
import { reviewStatus } from './review-status'
import ReviewCheckbox from './ReviewCheckbox.vue'
import FilePath from '../FilePath.vue'

const props = defineProps<{
  open: boolean
  store: DiffsStore
  document?: Document | ShadowRoot
}>()

const emit = defineEmits<{
  'update:open': [open: boolean]
}>()

const rows = computed(() => (props.store.diff?.files ?? [])
  .map(file => ({ file, status: reviewStatus(props.store, file) }))
  .sort((a, b) => a.file.path.localeCompare(b.file.path)))

const reviewedCount = computed(() => rows.value.filter(row => row.status === 'reviewed').length)

function shasWhere(reviewed: boolean) {
  return rows.value.filter(row => (row.status === 'reviewed') === reviewed).map(row => row.file.sha)
}

async function invert() {
  const [toUnmark, toMark] = [shasWhere(true), shasWhere(false)]
  await props.store.setReviewed(toUnmark, false)
  await props.store.setReviewed(toMark, true)
}

// The file header is always rendered (even collapsed), so plain scroll-into-view
// is enough - unlike the tree's navigate, which also expands the body.
function jumpTo(sha: string) {
  const root = props.document ?? document
  emit('update:open', false)
  scrollToFile(root, sha)
}
</script>

<template>
  <AppModal
    :title="$t('reviewProgress.title')"
    :description="$t('group.filesReviewed', { reviewed: reviewedCount, total: rows.length })"
    :open="open"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="outline" size="sm" icon="i-ph-checks" :disabled="reviewedCount === rows.length" @click="store.setReviewed(shasWhere(false), true)">
          {{ $t('reviewProgress.markAll') }}
        </UButton>
        <UButton color="neutral" variant="outline" size="sm" icon="i-ph-arrows-left-right" :disabled="rows.length === 0" @click="invert">
          {{ $t('reviewProgress.invert') }}
        </UButton>
        <UButton color="neutral" variant="outline" size="sm" icon="i-ph-arrow-counter-clockwise" :disabled="reviewedCount === 0 && store.changedSinceReviewed.size === 0" @click="store.setReviewed(rows.map(row => row.file.sha), false)">
          {{ $t('reviewProgress.reset') }}
        </UButton>
      </div>
      <ul class="flex flex-col text-sm">
        <li v-for="{ file, status } in rows" :key="file.sha" class="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-elevated/60">
          <ReviewCheckbox
            :status="status"
            :aria-label="$t('file.markReviewed')"
            @update="store.setReviewed([file.sha], $event)"
          />
          <button type="button" class="min-w-0 flex-1 text-left" @click="jumpTo(file.sha)">
            <FilePath :path="file.path" class="min-w-0" />
          </button>
          <span
            class="shrink-0 text-xs"
            :class="status === 'changed' ? 'text-orange-700 dark:text-orange-400' : status === 'reviewed' ? 'text-primary-600 dark:text-primary-400' : 'opacity-65'"
          >
            {{ $t(`reviewProgress.status.${status}`) }}
          </span>
        </li>
      </ul>
    </div>
  </AppModal>
</template>
