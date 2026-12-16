<script setup lang="ts">
import type { CommentThread } from '@pulls.review/core/types'
import type { DiffsStoreReviews } from '../../stores/types'
import { computed, ref } from 'vue'
import ReviewCommentCard from './ReviewCommentCard.vue'

const props = defineProps<{
  thread: CommentThread
  reviews: DiffsStoreReviews
}>()

const busy = ref(false)
const error = ref<string>()
const replying = ref(false)
const replyBody = ref('')

const canWrite = computed(() => props.reviews.canWrite)
// Resolve needs the GraphQL thread id (unknown without a token) and makes no
// sense on the viewer's own unsubmitted draft.
const canResolve = computed(() => canWrite.value && !!props.thread.threadId && !props.thread.pending)

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = undefined
  try {
    await action()
  }
  catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  }
  finally {
    busy.value = false
  }
}

async function sendReply() {
  const body = replyBody.value
  if (!body.trim())
    return
  await run(async () => {
    await props.reviews.reply(props.thread.rootId, body)
    replyBody.value = ''
    replying.value = false
  })
}
</script>

<template>
  <div class="my-1 max-w-200 overflow-hidden border border-default rounded-lg bg-default text-left font-sans">
    <div class="divide-y divide-default">
      <ReviewCommentCard
        v-for="comment in thread.comments"
        :key="comment.id"
        :comment="comment"
        :is-viewer="!!comment.author && comment.author.login === reviews.viewerLogin"
        :busy="busy"
        @edit="run(() => reviews.editComment(comment.id, $event))"
        @delete="run(() => reviews.deleteComment(comment.id))"
      />
    </div>
    <p v-if="error" class="px-3 pb-1 text-xs text-red-600 dark:text-red-400">
      {{ error }}
    </p>
    <footer v-if="canWrite" class="flex flex-col gap-2 border-t border-default bg-elevated/50 px-2 py-1.5">
      <template v-if="replying">
        <UTextarea
          v-model="replyBody"
          :rows="2"
          :placeholder="$t('review.replyPlaceholder')"
          :disabled="busy"
          @keydown.enter.meta="sendReply"
          @keydown.enter.ctrl="sendReply" class="w-full" />
        <div class="flex justify-end gap-2">
          <UButton size="sm" color="neutral" variant="ghost" :disabled="busy" @click="replying = false">
            {{ $t('common.cancel') }}
          </UButton>
          <UButton size="sm" :loading="busy" :disabled="!replyBody.trim()" @click="sendReply">
            {{ $t('common.reply') }}
          </UButton>
        </div>
      </template>
      <div v-else class="flex items-center gap-2">
        <button
          v-if="!thread.pending"
          type="button"
          class="flex-1 border border-default rounded bg-default px-2 py-1 text-left text-sm text-default opacity-65 hover:opacity-100"
          @click="replying = true"
        >
          {{ $t('review.replyPlaceholder') }}
        </button>
        <div v-else class="flex-1" />
        <UButton color="neutral" variant="outline" v-if="canResolve" size="sm" :disabled="busy" icon="i-ph-check-circle-duotone" @click="run(() => reviews.resolveThread(thread.threadId!))">
          {{ $t('review.resolve') }}
        </UButton>
      </div>
    </footer>
  </div>
</template>
