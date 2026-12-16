<script setup lang="ts">

defineProps<{
  pendingCommentCount: number
  compact?: boolean
}>()

defineEmits<{
  review: []
}>()
</script>

<template>
  <div class="relative shrink-0">
    <UButton
      size="sm"
      color="neutral" variant="outline"
      icon="i-ph-chat-centered-text-duotone"
      :aria-label="$t('review.addReview')"
      :title="$t('review.addReview')"
      @click="$emit('review')"
    >
      <span :class="compact ? 'hidden sm:inline' : undefined">{{ $t('review.addReview') }}</span>
    </UButton>
    <UBadge v-if="pendingCommentCount > 0" :label="pendingCommentCount" size="sm" class="absolute -right-2 -top-2" />
  </div>
</template>
