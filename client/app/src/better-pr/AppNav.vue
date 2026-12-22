<script setup lang="ts">
import { computed } from 'vue'
import NavControls from '../components/NavControls.vue'
import NoticeBell from './NoticeBell.vue'
import { isActive, runs } from './runs'

const active = computed(() => runs.value.filter(isActive).length)
const items = computed(() => [
  { to: '/', label: 'Inbox' },
  { to: '/activity', label: 'Activity', badge: active.value || undefined },
  { to: '/workspace', label: 'Workspace' },
])
</script>

<template>
  <header class="sticky top-0 z-nav border-b border-default bg-default">
    <div class="page flex h-12 items-center gap-0.5 sm:gap-4">
      <RouterLink to="/" class="flex shrink-0 items-center gap-2 font-semibold">
        <img src="/favicon.svg" alt="" class="size-6">
        <span class="max-sm:sr-only">better-pr</span>
      </RouterLink>
      <UNavigationMenu :items="items" class="flex-1" :ui="{ link: 'px-1.5 sm:px-2.5' }" aria-label="Main" />
      <div class="-me-1.5">
        <NavControls>
          <NoticeBell />
        </NavControls>
      </div>
    </div>
  </header>
</template>
