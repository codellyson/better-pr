<script setup lang="ts">
import { lostAccounts, PROVIDER_NAME } from './api'
import { cancelConnect, connect, connectError, connecting } from './connect'
import { isDesktop } from './desktop'
import { session } from './session'

const isConnected = (provider: string) => session.value?.identities?.some(identity => identity.provider === provider)
</script>

<template>
  <div v-if="connectError || lostAccounts.length || (isDesktop && connecting)" class="flex flex-col gap-2 border-b border-default bg-elevated px-4 py-2 text-sm">
    <div v-if="isDesktop && connecting" class="mx-auto max-w-6xl w-full flex items-center gap-3">
      <p class="flex-1" role="status">
        Approve better-pr on {{ PROVIDER_NAME[connecting] }} in your browser. This window updates by itself.
      </p>
      <UButton color="neutral" variant="outline" size="sm" @click="cancelConnect()">
        Cancel
      </UButton>
    </div>
    <template v-else>
      <div v-if="connectError" class="mx-auto max-w-6xl w-full flex items-center gap-3">
        <p class="flex-1" role="alert">
          {{ connectError }}
        </p>
        <UButton color="neutral" variant="ghost" size="sm" @click="connectError = ''">
          Dismiss
        </UButton>
      </div>
      <div v-for="provider in lostAccounts" :key="provider" class="mx-auto max-w-6xl w-full flex items-center gap-3">
        <p class="flex-1" role="status">
          {{ isConnected(provider) ? `Your ${PROVIDER_NAME[provider]} access expired. Reconnect to keep reviewing and shipping.` : `Connect ${PROVIDER_NAME[provider]} to open its repositories.` }}
        </p>
        <UButton size="sm" :loading="connecting === provider" :disabled="!!connecting" @click="connect(provider)">
          {{ isConnected(provider) ? 'Reconnect' : 'Connect' }}
        </UButton>
      </div>
    </template>
  </div>
</template>
