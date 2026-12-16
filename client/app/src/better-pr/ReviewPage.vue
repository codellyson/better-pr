<script setup lang="ts">
import LoadingState from '../components/LoadingState.vue'
import type { RequestRef } from '../source-routes'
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
        <LoadingState text="Loading the changes…" />
      </template>
      <template #error="{ error, retry }">
        <UEmpty variant="naked" icon="i-ph-warning-duotone" title="Couldn't load this request" :description="error.message">
          <template #actions>
            <UButton @click="retry">
              Try again
            </UButton>
            <UButton to="/" color="neutral" variant="outline">
              Back to inbox
            </UButton>
          </template>
        </UEmpty>
      </template>
    </DiffsPage>
    <ShipBar v-if="store.diff" :store="store" :request="ref" />
  </main>
</template>
