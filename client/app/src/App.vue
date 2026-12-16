<script setup lang="ts">
import LoadingState from './components/LoadingState.vue'
import { onScopeDispose, watch } from 'vue'
import { watchRuns } from './weaver/runs'
import { loadSession, session, sessionError } from './weaver/session'
import AccountNotice from './weaver/AccountNotice.vue'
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
  <UApp>
    <UEmpty v-if="sessionError && !session" variant="naked" icon="i-ph-plugs-duotone" title="Can't reach Weaver" class="pt-[20vh]" :description="sessionError">
      <template #actions>
        <UButton @click="loadSession()">
          Try again
        </UButton>
      </template>
    </UEmpty>
    <LoadingState v-else-if="!session" text="Opening Weaver…" class="pt-[20vh]" />
    <SignInPage v-else-if="!session.signedIn" />
    <template v-else>
      <AccountNotice />
      <!-- Keyed by path: going from one request to the next remounts the page and its store. -->
      <RouterView v-slot="{ Component, route }">
        <component :is="Component" :key="route.path" />
      </RouterView>
    </template>
  </UApp>
</template>
