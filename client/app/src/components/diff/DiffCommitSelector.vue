<script setup lang="ts">
import type { CommitNav } from '../../composables/useCommitView'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatTimeAgo } from '../../i18n/time-ago'
import IconButton from '../IconButton.vue'

const props = defineProps<{ nav: CommitNav }>()

const { t, locale } = useI18n()

// The radio group needs a value for "all changes"; a sha is never empty.
const ALL = ''

const index = computed(() => props.nav.commits.findIndex(commit => commit.sha === props.nav.selected))
const count = computed(() => props.nav.commits.length)

const label = computed(() => {
  if (!props.nav.selected)
    return t('commits.count', count.value)
  // A deep-linked sha outside the list (beyond GitHub's cap, or mistyped) still reads as a commit.
  return index.value === -1 ? props.nav.selected.slice(0, 7) : t('commits.position', { index: index.value + 1, total: count.value })
})

function step(offset: number) {
  props.nav.select(props.nav.commits[index.value + offset]?.sha)
}

function subject(message: string) {
  return message.split('\n', 1)[0]
}

const items = computed(() => [
  { value: ALL, label: t('commits.all'), date: undefined },
  ...props.nav.commits.map(commit => ({ value: commit.sha, label: subject(commit.message), date: commit.date })),
])
</script>

<template>
  <span class="flex items-center gap-1">
    <IconButton
      v-if="nav.selected"
      icon="i-ph-caret-left"
      compact
      :label="$t('commits.older')"
      :disabled="index <= 0"
      @click="step(-1)"
    />
    <USelectMenu
      :model-value="nav.selected ?? ALL"
      :items="items"
      value-key="value"
      icon="i-ph-git-commit-duotone"
      size="sm"
      :search-input="false"
      :ui="{ content: 'w-120 max-w-[90vw]' }"
      @update:model-value="nav.select($event || undefined)"
    >
      {{ label }}
      <template #item-trailing="{ item }">
        <code v-if="item.value" class="text-xs opacity-65">{{ item.value.slice(0, 7) }}</code>
        <time v-if="item.date" :datetime="item.date" class="text-xs opacity-65">{{ formatTimeAgo(new Date(item.date), locale) }}</time>
      </template>
    </USelectMenu>
    <IconButton
      v-if="nav.selected"
      icon="i-ph-caret-right"
      compact
      :label="$t('commits.newer')"
      :disabled="index === -1 || index >= count - 1"
      @click="step(1)"
    />
  </span>
</template>
