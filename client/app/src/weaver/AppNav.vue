<script setup lang="ts">
import { computed } from 'vue'
import NavControls from '../components/NavControls.vue'
import { isActive, runs } from './runs'

const active = computed(() => runs.value.filter(isActive).length)
const links = [
  { to: '/', label: 'Inbox' },
  { to: '/activity', label: 'Activity' },
  { to: '/workspace', label: 'Workspace' },
]
</script>

<template>
  <header class="sticky top-0 z-nav border-b border-base bg-base px-2 sm:px-4">
    <div class="mxa h-12 max-w-5xl w-full flex items-center gap-2 sm:gap-4">
      <span class="font-semibold">Weaver</span>
      <nav class="flex flex-1 items-center text-sm sm:gap-1" aria-label="Main">
        <RouterLink
          v-for="link in links" :key="link.to" :to="link.to"
          class="flex items-center gap-1.5 rounded-md px-2 py-1 color-muted hover:bg-hover hover:color-base"
          exact-active-class="bg-active color-base!"
        >
          {{ link.label }}
          <span v-if="link.to === '/activity' && active" class="rounded-full bg-primary-500/15 px-1.5 text-xs color-active tabular-nums">{{ active }}</span>
        </RouterLink>
      </nav>
      <NavControls />
    </div>
  </header>
</template>
