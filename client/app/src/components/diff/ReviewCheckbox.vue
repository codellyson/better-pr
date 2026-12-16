<script setup lang="ts">
import type { ReviewStatus } from './review-status'
import { computed } from 'vue'

// Two half states a review needs: `partial` (a folder with some files reviewed) and
// `changed` (reviewed, then the file changed), the latter in orange to demand a look.
const props = defineProps<{
  status: ReviewStatus | 'partial'
  ariaLabel?: string
}>()

const emit = defineEmits<{
  update: [reviewed: boolean]
}>()

const modelValue = computed(() => props.status === 'reviewed' ? true : props.status === 'unreviewed' ? false : 'indeterminate')
</script>

<template>
  <UCheckbox
    :model-value="modelValue"
    :color="status === 'changed' ? 'warning' : 'primary'"
    :aria-label="ariaLabel"
    @update:model-value="emit('update', $event === true)"
  />
</template>
