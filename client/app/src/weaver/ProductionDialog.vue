<script setup lang="ts">
import type { ProductionPreview } from './api'
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import FeedbackLoading from '@antfu/design/components/Feedback/FeedbackLoading.vue'
import { ref, watch } from 'vue'
import AppModal from '../components/AppModal.vue'
import { api, messageOf } from './api'

const props = defineProps<{
  /** Where to read what would go live. */
  previewPath: string
  /** Ships exactly the previewed commits; the server refuses if either branch moved since. */
  confirm: (preview: ProductionPreview) => Promise<void>
  /** The request itself is not on dev yet, so the list below leaves it out. */
  beforeMerge?: string
}>()
const open = defineModel<boolean>('open', { required: true })

const preview = ref<ProductionPreview>()
const error = ref('')
const busy = ref(false)

async function load() {
  preview.value = undefined
  error.value = ''
  try {
    preview.value = await api<ProductionPreview>(props.previewPath)
  }
  catch (reason) {
    error.value = messageOf(reason)
  }
}
watch(open, isOpen => isOpen && load())

async function ship() {
  busy.value = true
  error.value = ''
  try {
    await props.confirm(preview.value!)
    open.value = false
  }
  catch (reason) {
    const message = messageOf(reason)
    await load()
    error.value = message
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <AppModal v-model:open="open" title="Ship to production" body-class="flex flex-col gap-4 text-sm">
    <p v-if="error" class="color-error-500" role="alert">
      {{ error }}
    </p>
    <FeedbackLoading v-if="!preview && !error" text="Checking what would go live…" />
    <template v-if="preview">
      <p>
        <template v-if="beforeMerge">
          <strong>{{ beforeMerge }}</strong> merges into dev first. Once dev passes, everything on dev goes live.
        </template>
        <template v-else>
          Everything on dev goes live.
        </template>
      </p>
      <div v-if="preview.ridingCommits.length">
        <h3 class="mb-1 font-semibold">
          {{ beforeMerge ? 'Already on dev, going live too' : 'Going live' }} <span class="font-normal color-muted tabular-nums">{{ preview.ridingCommits.length }}</span>
        </h3>
        <ul class="max-h-60 overflow-auto border border-base rounded-md">
          <li v-for="commit in preview.ridingCommits" :key="commit.sha" class="flex gap-2 border-b border-base px-3 py-1.5 last:border-b-0">
            <code class="color-muted">{{ commit.sha.slice(0, 7) }}</code><span class="min-w-0 break-words">{{ commit.title }}</span>
          </li>
        </ul>
      </div>
      <p v-else class="color-muted">
        {{ beforeMerge ? 'Nothing else is waiting on dev.' : 'Dev and production already match.' }}
      </p>
    </template>
    <div class="flex justify-end gap-2">
      <ActionButton @click="open = false">
        Cancel
      </ActionButton>
      <ActionButton v-if="preview" variant="primary" :loading="busy" :disabled="busy" @click="ship()">
        Ship to production
      </ActionButton>
      <ActionButton v-else-if="error" @click="load()">
        Try again
      </ActionButton>
    </div>
  </AppModal>
</template>
