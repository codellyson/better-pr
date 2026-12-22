<script setup lang="ts">
import type { ReviewComment } from '@pulls.review/core/types'
import { Markdown } from '@comark/vue'
import { ref } from 'vue'
import { formatTimeAgo } from '../../i18n/time-ago'
import GithubAvatar from '../GithubAvatar.vue'
import IconButton from '../IconButton.vue'

const props = defineProps<{
  comment: ReviewComment
  /** The comment belongs to the token's user - shows edit/delete. */
  isViewer: boolean
  busy?: boolean
}>()

const emit = defineEmits<{
  edit: [body: string]
  delete: []
}>()

const editing = ref(false)
const draft = ref('')

function startEditing() {
  draft.value = props.comment.body
  editing.value = true
}

function saveEdit() {
  if (!draft.value.trim())
    return
  emit('edit', draft.value)
  editing.value = false
}
</script>

<template>
  <article class="flex flex-col gap-1.5 px-3 py-2 text-sm">
    <header class="flex items-center gap-2">
      <GithubAvatar v-if="comment.author" :login="comment.author.login" :avatar-url="comment.author.avatarUrl" :size="20" />
      <span class="font-medium">{{ comment.author?.login ?? 'ghost' }}</span>
      <time :datetime="comment.createdAt" :title="new Date(comment.createdAt).toLocaleString()" class="text-xs opacity-65">{{ formatTimeAgo(new Date(comment.createdAt), 'en') }}</time>
      <UBadge v-if="comment.pending" color="warning" variant="subtle" size="sm" :label="$t('review.pending')" />
      <div class="flex-auto" />
      <template v-if="isViewer && !editing">
        <IconButton compact icon="i-ph-pencil-simple-duotone" :label="$t('review.editComment')" :disabled="busy" @click="startEditing" />
        <IconButton compact icon="i-ph-trash-duotone" :label="$t('review.deleteComment')" :disabled="busy" @click="emit('delete')" />
      </template>
    </header>
    <div v-if="editing" class="flex flex-col gap-2">
      <UTextarea v-model="draft" :rows="3" :disabled="busy" @keydown.enter.meta="saveEdit" @keydown.enter.ctrl="saveEdit" class="w-full" />
      <div class="flex justify-end gap-2">
        <UButton size="sm" color="neutral" variant="ghost" :disabled="busy" @click="editing = false">
          {{ $t('common.cancel') }}
        </UButton>
        <UButton size="sm" :disabled="busy || !draft.trim()" @click="saveEdit">
          {{ $t('common.save') }}
        </UButton>
      </div>
    </div>
    <Suspense v-else>
      <Markdown :value="comment.body" class="review-comment-markdown text-sm" />
    </Suspense>
  </article>
</template>
