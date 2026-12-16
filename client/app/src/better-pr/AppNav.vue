<script setup lang="ts">
import { computed } from 'vue'
import NavControls from '../components/NavControls.vue'
import { isActive, runs } from './runs'

const active = computed(() => runs.value.filter(isActive).length)
const items = computed(() => [
  { to: '/', label: 'Inbox' },
  { to: '/activity', label: 'Activity', badge: active.value || undefined },
  { to: '/workspace', label: 'Workspace' },
])
</script>

<template>
  <header class="sticky top-0 z-nav border-b border-default bg-default px-2 sm:px-4">
    <div class="mx-auto flex h-12 w-full max-w-5xl items-center gap-0.5 sm:gap-4">
      <span class="pl-1 font-semibold">better-pr</span>
      <UNavigationMenu :items="items" class="flex-1" :ui="{ link: 'px-1.5 sm:px-2.5' }" aria-label="Main" />
      <NavControls />
    </div>
  </header>
</template>
