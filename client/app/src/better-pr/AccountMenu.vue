<script setup lang="ts">
import { computed } from 'vue'
import { messageOf } from './api'
import { isDesktop, MAC_APP_URL } from './desktop'
import { session, signOut } from './session'

const toast = useToast()

const items = computed(() => [
  (session.value?.identities ?? []).map(({ provider, login }) => ({
    type: 'label' as const,
    label: login,
    icon: provider === 'gitlab' ? 'i-ph-gitlab-logo-duotone' : 'i-ph-github-logo-duotone',
  })),
  isDesktop ? [] : [{ label: 'Download for Mac', icon: 'i-ph-apple-logo-duotone', to: MAC_APP_URL, target: '_blank' }],
  [{ label: 'Sign out', icon: 'i-ph-sign-out-duotone', onSelect: leave }],
].filter(group => group.length))

async function leave() {
  await signOut().catch(reason => toast.add({ title: 'Could not sign out', description: messageOf(reason), color: 'error' }))
}
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <UButton icon="i-ph-user-circle-duotone" color="neutral" variant="ghost" aria-label="Your account" title="Your account" />
  </UDropdownMenu>
</template>
