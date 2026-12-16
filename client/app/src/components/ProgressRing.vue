<script setup lang="ts">
import { computed } from 'vue'

/** Nuxt UI only has a progress bar; this is its ring, small enough to sit in a line of text. */
const props = defineProps<{
  /** 0 to 1. */
  value: number
  size: number
  thickness: number
}>()

const radius = computed(() => (props.size - props.thickness) / 2)
const circumference = computed(() => 2 * Math.PI * radius.value)
</script>

<template>
  <svg :width="size" :height="size" :viewBox="`0 0 ${size} ${size}`" class="-rotate-90" aria-hidden="true" fill="none" :stroke-width="thickness">
    <circle :cx="size / 2" :cy="size / 2" :r="radius" class="stroke-current opacity-40" />
    <circle
      :cx="size / 2" :cy="size / 2" :r="radius" class="stroke-primary transition-all" stroke-linecap="round"
      :stroke-dasharray="circumference" :stroke-dashoffset="circumference * (1 - Math.min(Math.max(value, 0), 1))"
    />
  </svg>
</template>
