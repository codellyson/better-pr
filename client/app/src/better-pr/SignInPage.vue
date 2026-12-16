<script setup lang="ts">
import { PROVIDER_NAME } from './api'
import { cancelConnect, connect, connectError, connecting } from './connect'
import { isDesktop } from './desktop'
import { session } from './session'
</script>

<template>
  <main class="mx-auto max-w-88 flex flex-col gap-5 px-4 pt-[18vh]">
    <div>
      <h1 class="text-xl font-semibold">
        Sign in to better-pr
      </h1>
      <p class="mt-1 text-sm text-muted">
        Review merge requests one scope at a time, then ship them.
      </p>
    </div>

    <div v-if="isDesktop && connecting" class="flex flex-col items-start gap-3 text-sm">
      <p role="status">
        Approve better-pr on {{ PROVIDER_NAME[connecting] }} in your browser. This window updates by itself.
      </p>
      <UButton color="neutral" variant="outline" @click="cancelConnect()">
        Cancel
      </UButton>
    </div>
    <div v-else class="flex flex-col gap-2">
      <UButton
        v-for="provider in session?.providers" :key="provider" color="neutral" variant="outline"
        class="justify-center"
        :icon="provider === 'gitlab' ? 'i-ph-gitlab-logo-duotone' : 'i-ph-github-logo-duotone'"
        :disabled="!!connecting" :loading="connecting === provider"
        @click="connect(provider)"
      >
        Continue with {{ PROVIDER_NAME[provider] }}
      </UButton>
      <p v-if="!session?.providers.length" class="text-sm text-muted">
        This server has no GitHub or GitLab sign-in set up yet.
      </p>
    </div>

    <p v-if="connectError" class="text-sm" role="alert">
      {{ connectError }}
    </p>
  </main>
</template>
