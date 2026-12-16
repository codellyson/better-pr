<script setup lang="ts">
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import FeedbackEmptyState from '@antfu/design/components/Feedback/FeedbackEmptyState.vue'
import FeedbackLoading from '@antfu/design/components/Feedback/FeedbackLoading.vue'
import { onScopeDispose, watch } from 'vue'
import { watchRuns } from './weaver/runs'
import { loadSession, session, sessionError } from './weaver/session'
import SignInPage from './weaver/SignInPage.vue'

loadSession()

let stop: (() => void) | undefined
watch(() => session.value?.signedIn, (signedIn) => {
  stop?.()
  stop = signedIn ? watchRuns() : undefined
}, { immediate: true })
onScopeDispose(() => stop?.())
</script>

<template>
  <div class="min-h-screen bg-base color-base">
    <FeedbackEmptyState v-if="sessionError && !session" icon="i-ph:plugs-duotone" title="Can't reach Weaver" class="pt-[20vh]">
      <template #hint>
        {{ sessionError }}
      </template>
      <template #actions>
        <ActionButton variant="primary" @click="loadSession()">
          Try again
        </ActionButton>
      </template>
    </FeedbackEmptyState>
    <FeedbackLoading v-else-if="!session" text="Opening Weaver…" class="pt-[20vh]" />
    <SignInPage v-else-if="!session.signedIn" />
    <!-- Keyed by path: going from one request to the next remounts the page and its store. -->
    <RouterView v-else v-slot="{ Component, route }">
      <component :is="Component" :key="route.path" />
    </RouterView>
  </div>
</template>
