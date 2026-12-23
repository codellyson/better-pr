<script setup lang="ts">
import LoadingState from './components/LoadingState.vue'
import { onScopeDispose, watch } from 'vue'
import { watchForNews } from './better-pr/notices'
import { poll } from './better-pr/poll'
import { loadRequests } from './better-pr/requests'
import { watchRuns } from './better-pr/runs'
import { loadSession, session, sessionError } from './better-pr/session'
import AccountNotice from './better-pr/AccountNotice.vue'
import { isDesktop } from './better-pr/desktop'
import LandingPage from './better-pr/LandingPage.vue'
import SignInPage from './better-pr/SignInPage.vue'
import UpdateNotice from './better-pr/UpdateNotice.vue'

loadSession()

// The server already filled the page with the landing page: keep it up while the session loads.
const landingFirst = !!document.querySelector('#app[data-landing]')

let stop: (() => void) | undefined
watch(() => session.value?.signedIn, (signedIn) => {
  stop?.()
  if (!signedIn)
    return void (stop = undefined)
  const stops = [watchRuns(), watchForNews(), poll(async () => void await loadRequests(), () => 60_000).stop]
  stop = () => stops.forEach(end => end())
}, { immediate: true })
onScopeDispose(() => stop?.())
</script>

<template>
  <UApp>
    <UpdateNotice v-if="isDesktop" />
    <UEmpty v-if="sessionError && !session" variant="naked" icon="i-ph-plugs-duotone" title="Can't reach better-pr" class="pt-[20vh]" :description="sessionError">
      <template #actions>
        <UButton @click="loadSession()">
          Try again
        </UButton>
      </template>
    </UEmpty>
    <LandingPage v-else-if="!session && landingFirst" />
    <LoadingState v-else-if="!session" text="Opening better-pr…" class="pt-[20vh]" />
    <template v-else-if="!session.signedIn">
      <SignInPage v-if="isDesktop" />
      <LandingPage v-else />
    </template>
    <template v-else>
      <AccountNotice />
      <!-- Keyed by path: going from one request to the next remounts the page and its store. -->
      <RouterView v-slot="{ Component, route }">
        <component :is="Component" :key="route.path" />
      </RouterView>
    </template>
  </UApp>
</template>
