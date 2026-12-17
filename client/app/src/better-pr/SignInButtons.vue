<script setup lang="ts">
import { PROVIDER_NAME } from './api'
import { cancelConnect, connect, connectError, connecting } from './connect'
import { isDesktop } from './desktop'
import { session } from './session'
</script>

<template>
  <div class="flex flex-col gap-2">
    <div v-if="isDesktop && connecting" class="flex flex-col items-start gap-3 text-sm">
      <p role="status">
        Approve better-pr on {{ PROVIDER_NAME[connecting] }} in your browser. This window updates by itself.
      </p>
      <UButton color="neutral" variant="outline" @click="cancelConnect()">
        Cancel
      </UButton>
    </div>
    <template v-else>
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
    </template>
    <p v-if="connectError" class="text-sm" role="alert">
      {{ connectError }}
    </p>
  </div>
</template>
