<script setup lang="ts">
import type { ReviewVerdict } from '@pulls.review/core/types'
import type { DiffsStoreReviews } from '../../stores/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppModal from '../AppModal.vue'

const props = defineProps<{
  open: boolean
  reviews: DiffsStoreReviews
  authorLogin?: string
  document?: Document | ShadowRoot
}>()

const emit = defineEmits<{
  'update:open': [open: boolean]
}>()

const body = ref('')
const verdict = ref<ReviewVerdict>('COMMENT')
const busy = ref(false)
const error = ref<string>()

const { t } = useI18n()
const isOwnPr = computed(() => !props.reviews.gitlabRules && !!props.authorLogin && !!props.reviews.viewerLogin
  && props.authorLogin.toLowerCase() === props.reviews.viewerLogin.toLowerCase())
watch(isOwnPr, (own) => {
  if (own)
    verdict.value = 'COMMENT'
})
const verdictOptions = computed(() => [
  { value: 'COMMENT', label: t('review.comment'), icon: 'i-octicon-comment-16' },
  { value: 'APPROVE', label: t('review.approve'), icon: 'i-octicon-check-circle-16', disabled: isOwnPr.value },
  { value: 'REQUEST_CHANGES', label: t('review.requestChanges'), icon: 'i-octicon-code-review-16', disabled: isOwnPr.value },
].filter(option => !props.reviews.gitlabRules || option.value !== 'REQUEST_CHANGES'))

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = undefined
  try {
    await action()
    body.value = ''
    verdict.value = 'COMMENT'
    emit('update:open', false)
  }
  catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <AppModal
    :title="$t('review.reviewChanges')"
    :open="open"
    @update:open="emit('update:open', $event)"
  >
    <div class="w-full flex flex-col gap-3 p-3">
      <p v-if="reviews.pendingCommentCount > 0" class="text-sm opacity-65">
        {{ $t('review.includesPending', { n: reviews.pendingCommentCount }, reviews.pendingCommentCount) }}
      </p>
      <UTextarea
        v-model="body"
        :rows="4"
        :placeholder="$t('review.summaryPlaceholder')"
        :disabled="busy"
        :color="!!error ? 'error' : undefined" :highlight="!!error" class="w-full" />

      <p v-if="error" class="text-sm text-red-600 dark:text-red-400">
        {{ error }}
      </p>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <UTabs
      :model-value="verdict"
      :items="verdictOptions"
      :content="false"
      size="sm"
      class="w-max"
      @update:model-value="verdict = $event as ReviewVerdict"
    />
        <div class="flex-auto" />
        <UButton
          v-if="reviews.pendingReview"
          color="neutral" variant="ghost"
          class="text-red-600 dark:text-red-400"
          :disabled="busy"
          @click="run(() => props.reviews.discardPendingReview())"
        >
          {{ $t('review.discard') }}
        </UButton>
        <div class="flex-auto" />
        <UButton
          class="px-3"
          :loading="busy"
          :disabled="verdict !== 'APPROVE' && !body.trim() && reviews.pendingCommentCount === 0"
          @click="run(() => props.reviews.submitReview(verdict, body))"
        >
          {{ $t('common.submit') }}
        </UButton>
      </div>
      <p v-if="isOwnPr" class="text-xs text-muted">
        {{ $t('review.ownPrCommentOnly') }}
      </p>
    </div>
  </AppModal>
</template>
