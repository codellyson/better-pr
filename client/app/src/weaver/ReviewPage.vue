<script setup lang="ts">
import type { RequestRef } from '../source-routes'
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import FeedbackEmptyState from '@antfu/design/components/Feedback/FeedbackEmptyState.vue'
import FeedbackLoading from '@antfu/design/components/Feedback/FeedbackLoading.vue'
import { useAppContext } from '../app-context'
import DiffsPage from '../components/diff/DiffsPage.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { createDiffsStore } from '../stores/diffs-store'
import ShipBar from './ShipBar.vue'
import { createRequestSource } from './source'

const props = defineProps<{ sourceRef: RequestRef }>()

// Read once: `App.vue` keys the routed page by path, so another request mounts a fresh page and store.
const ref = props.sourceRef
const store = createDiffsStore(createRequestSource(ref), { cache: useAppContext().cache })
useDocumentTitle(() => store.diff ? `${store.diff.title} (${store.diff.label})` : ref.repo)
void store.load()
</script>

<template>
  <main>
    <DiffsPage :store="store">
      <template #loading>
        <FeedbackLoading text="Loading the changes…" />
      </template>
      <template #error="{ error, retry }">
        <FeedbackEmptyState icon="i-ph:warning-duotone" title="Couldn't load this request">
          <template #hint>
            {{ error.message }}
          </template>
          <template #actions>
            <ActionButton variant="primary" @click="retry">
              Try again
            </ActionButton>
            <RouterLink to="/" class="btn-action">
              Back to inbox
            </RouterLink>
          </template>
        </FeedbackEmptyState>
      </template>
    </DiffsPage>
    <ShipBar v-if="store.diff" :store="store" :request="ref" />
  </main>
</template>
