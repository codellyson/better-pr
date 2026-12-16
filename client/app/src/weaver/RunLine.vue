<script setup lang="ts">
import type { Run } from './api'
import { computed } from 'vue'
import { stationsOf } from './runs'

const props = defineProps<{ run: Run }>()
const stations = computed(() => stationsOf(props.run))

const DOT = {
  passed: 'bg-primary-500 border-primary-500',
  current: 'bg-base border-primary-500 ring-4 ring-primary-500/20 motion-safe:animate-pulse',
  stopped: 'bg-error-500 border-error-500',
  ahead: 'bg-base border-gray/40',
}
const SPOKEN = { passed: 'done', current: 'in progress', stopped: 'stopped here', ahead: 'not yet' }
</script>

<template>
  <ol class="w-full flex items-start sm:w-auto" aria-label="Progress">
    <li v-for="(station, i) in stations" :key="station.label" class="relative min-w-0 flex flex-1 flex-col items-center gap-1.5 sm:w-22 sm:flex-none">
      <span v-if="i" class="absolute right-1/2 top-[5px] h-0.5 w-full" :class="station.state === 'ahead' ? 'bg-gray/25' : 'bg-primary-500'" aria-hidden="true" />
      <span class="relative h-3 w-3 border-2 rounded-full" :class="DOT[station.state]" aria-hidden="true" />
      <span class="text-center text-xs leading-tight" :class="station.state === 'ahead' ? 'color-muted' : station.state === 'stopped' ? 'color-error-500' : ''">
        {{ station.label }}<span class="sr-only">, {{ SPOKEN[station.state] }}</span>
      </span>
    </li>
  </ol>
</template>
