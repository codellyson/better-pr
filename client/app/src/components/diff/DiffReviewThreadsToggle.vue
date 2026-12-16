<script setup lang="ts">
import IconButton from '../IconButton.vue'

defineProps<{
  showThreads: boolean
}>()

defineEmits<{
  'update:showThreads': [value: boolean]
}>()
</script>

<template>
  <IconButton
    class="shrink-0"
    :class="showThreads ? '' : 'opacity-65'"
    :icon="showThreads ? 'i-ph-chats-duotone' : 'i-ph-chats'"
    :label="$t(showThreads ? 'review.hideComments' : 'review.showComments')"
    @click="$emit('update:showThreads', !showThreads)"
  />
</template>
