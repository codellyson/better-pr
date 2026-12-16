<script setup lang="ts">
import type { ResolvedGroupWithChildren } from './group-utils'
import { computed } from 'vue'
import { CATEGORY_COLOR_CLASS } from './category-icons'
import CriticalMark from './CriticalMark.vue'
import DiffStats from './DiffStats.vue'
import { countGroupFiles, countGroupStats, groupIsCritical, groupProgress } from './group-utils'
import GroupCategoryIcon from './GroupCategoryIcon.vue'
import IconButton from '../IconButton.vue'
import ProgressRing from '../ProgressRing.vue'

const props = defineProps<{
  group: ResolvedGroupWithChildren
  active: boolean
  reviewed: Set<string>
  expanded?: boolean
}>()

defineEmits<{
  select: [key: string]
  toggle: []
}>()

const stats = computed(() => countGroupStats(props.group))
const fileCount = computed(() => countGroupFiles(props.group))
const subgroupCount = computed(() => props.group.children.length)
const progress = computed(() => groupProgress(props.group, props.reviewed))
const isCritical = computed(() => groupIsCritical(props.group))
</script>

<template>
  <div
    class="flex items-center border border-b-2 border-default rounded-t transition-all"
    :class="[
      CATEGORY_COLOR_CLASS[group.category],
      active ? 'border-b-current shadow -translate-y-px' : '',
    ]"
  >
    <button
      type="button"
      :class="[
        active ? 'opacity-100' : 'opacity-65 hover:opacity-100',
      ]"
      class="group flex items-center gap-2 px-2 py-0.5 text-left text-sm text-default hover:bg-elevated"
      @click="$emit('select', group.key)"
    >
      <div class="flex flex-col items-start">
        <div class="flex items-center gap-1.5">
          <GroupCategoryIcon
            :category="group.category"
            class="text-sm group-hover:saturate-100"
            :class="active ? '' : 'saturate-0'"
          />
          <span>{{ group.label }}</span>
          <CriticalMark v-if="isCritical" class="text-sm" />
        </div>
        <div class="flex items-center text-xs">
          <DiffStats :additions="stats.added" :deletions="stats.deleted" />
          <span class="opacity-50">・{{ $t('common.files', { n: fileCount }, fileCount) }}</span>
          <span v-if="subgroupCount" class="opacity-50">・{{ $t('common.subgroups', { n: subgroupCount }, subgroupCount) }}</span>
        </div>
      </div>
      <ProgressRing v-if="progress !== 0" :value="progress" :size="18" :thickness="2" class="text-default" />
      <IconButton
        v-if="subgroupCount"
        type="button"
        :icon="expanded ? 'i-ph-caret-up' : 'i-ph-caret-down'"
        :aria-expanded="expanded"
        class="-mr-1 text-xs"
        :label="$t(expanded ? 'group.hideSubgroups' : 'group.showSubgroups')"
        @click.stop="$emit('toggle')"
      />
    </button>
  </div>
</template>
