<script setup lang="ts">
import type { Run } from './api'
import { TransitionPresets, usePreferredReducedMotion, useTransition } from '@vueuse/core'
import { computed, useTemplateRef } from 'vue'
import { headOf, isActive, stationsOf, useClock } from './runs'

const props = defineProps<{ run: Run }>()

// The request's branch curves up into its target, and the target into the second branch if there is one.
const SHAPE = {
  dev: { width: 264, height: 50, lanes: [16, 42], path: 'M6 42H106C146 42 136 16 176 16H258' },
  prod: { width: 356, height: 76, lanes: [16, 42, 68], path: 'M6 68H86C120 68 108 42 142 42H220C254 42 242 16 276 16H350' },
}
const shape = computed(() => SHAPE[props.run.destination])
const short = (name: string, most: number) => name.length > most ? `${name.slice(0, most - 1)}…` : name
const lanes = computed(() => {
  const { run } = props
  const names = run.destination === 'prod' ? [run.promote_to!, run.target, run.source] : [run.target, run.source]
  return names.map((name, i) => ({ name: short(name, i === names.length - 1 ? 16 : 30), y: shape.value.lanes[i]! }))
})

const active = computed(() => isActive(props.run))
const stopped = computed(() => !active.value && props.run.state !== 'done')
const clock = useClock()
const motion = usePreferredReducedMotion()
const head = useTransition(() => headOf(props.run, active.value ? clock.value.getTime() : 0), {
  duration: 1200,
  transition: TransitionPresets.easeOutCubic,
  disabled: computed(() => motion.value === 'reduce'),
})

const line = useTemplateRef<SVGPathElement>('line')
const dots = computed(() => {
  const path = line.value
  // Read before the early return, so this follows the shape as well.
  const behind = [0, 13, 26]
  if (!path || !shape.value)
    return []
  const at = path.getTotalLength() * head.value / 100
  return behind.map(gap => path.getPointAtLength(Math.max(0, at - gap)))
})

const SPOKEN = { passed: 'done', current: 'in progress', stopped: 'stopped here', ahead: 'not yet' }
const spoken = computed(() => stationsOf(props.run).map(station => `${station.label}: ${SPOKEN[station.state]}`).join(', '))
</script>

<template>
  <svg role="img" :aria-label="spoken" :viewBox="`0 0 ${shape.width} ${shape.height}`" :width="shape.width" :height="shape.height" fill="none" stroke-linecap="round" class="-mx-1.5 max-w-full shrink-0" :class="stopped ? 'text-error' : 'text-primary-600 dark:text-primary-400'">
    <g class="stroke-(--ui-border-accented)" stroke-width="3">
      <path v-for="lane in lanes.slice(0, -1)" :key="lane.y" :d="`M6 ${lane.y}H${shape.width - 6}`" />
      <path :d="shape.path" />
    </g>
    <text v-for="lane in lanes" :key="lane.y" x="6" :y="lane.y - 6" class="fill-(--ui-text-muted) text-[11px]">{{ lane.name }}</text>
    <path ref="line" :d="shape.path" pathLength="100" stroke="currentColor" stroke-width="4" stroke-dasharray="100 200" :stroke-dashoffset="100 - head" />
    <template v-if="dots.length">
      <circle v-if="active" :cx="dots[0]!.x" :cy="dots[0]!.y" r="5" fill="currentColor" class="origin-center [transform-box:fill-box] motion-safe:animate-ping" />
      <circle v-for="(dot, i) in dots" :key="i" :cx="dot.x" :cy="dot.y" r="5" fill="currentColor" stroke="var(--ui-bg)" stroke-width="2" />
      <circle v-if="run.state === 'done'" :cx="dots[0]!.x" :cy="dots[0]!.y" r="5" fill="currentColor" class="opacity-0 origin-center [transform-box:fill-box] motion-safe:animate-[ping_900ms_ease-out_1100ms_1]" />
    </template>
  </svg>
</template>
