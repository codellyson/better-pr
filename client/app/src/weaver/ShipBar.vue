<script setup lang="ts">
import type { RequestRef } from '../source-routes'
import type { DiffsStore } from '../stores/types'
import type { ProductionPreview, RequestStatus, Run } from './api'
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import { useElementSize } from '@vueuse/core'
import { computed, onScopeDispose, ref, useTemplateRef, watch, watchEffect } from 'vue'
import { api, messageOf, requestQuery } from './api'
import { poll } from './poll'
import ProductionDialog from './ProductionDialog.vue'
import RunLine from './RunLine.vue'
import { isActive, loadRuns, runs } from './runs'
import { verdictOf } from './verdict'

const props = defineProps<{ store: DiffsStore, request: RequestRef }>()

const query = requestQuery(props.request)
const status = ref<RequestStatus>()
const error = ref('')
const busy = ref(false)
const productionOpen = ref(false)

const { now: check, stop: stopChecking } = poll(async () => {
  try {
    status.value = await api<RequestStatus>(`/api/status?${query}`)
    error.value = ''
  }
  catch (reason) {
    error.value = messageOf(reason)
  }
}, () => status.value?.merged ? undefined : 20_000)
onScopeDispose(stopChecking)

const verdict = computed(() => status.value && verdictOf(status.value))
const run = computed(() => runs.value.find(entry => entry.provider === props.request.provider && entry.repo === props.request.repo && String(entry.number) === props.request.number))
const moving = computed(() => !!run.value && isActive(run.value))
// The run knows about the merge seconds before the next poll would.
watch(() => run.value?.state, () => void check())

/** What is on screen is no longer what would merge. */
const outdated = computed(() => !!status.value && !status.value.merged && status.value.headSHA !== props.store.diff?.head?.sha)
const left = computed(() => props.store.diff!.files.filter(file => !props.store.reviewed.has(file.sha)).length)

async function ship(destination: 'dev' | 'prod', preview?: ProductionPreview) {
  const { provider, repo, number } = props.request
  const started = await api<Run>('/api/runs', 'POST', {
    provider, repo, number: Number(number), destination,
    headSHA: props.store.diff!.head!.sha,
    ...(preview ? { confirmProduction: true, devSHA: preview.devSHA, prodSHA: preview.prodSHA } : {}),
  })
  runs.value = [started, ...runs.value]
  void loadRuns()
}

async function act(task: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await task()
  }
  catch (reason) {
    const message = messageOf(reason)
    await check()
    error.value = message
  }
  finally {
    busy.value = false
  }
}

const stop = () => act(async () => {
  await api(`/api/runs/${run.value!.id}/stop`, 'POST')
  await loadRuns()
})

const bar = useTemplateRef<HTMLElement>('bar')
const { height } = useElementSize(bar, undefined, { box: 'border-box' })
watchEffect(() => document.documentElement.style.setProperty('--ship-bar-height', `${height.value}px`))
onScopeDispose(() => document.documentElement.style.removeProperty('--ship-bar-height'))

const TONE = { good: 'bg-success-500', busy: 'bg-warning-500', bad: 'bg-error-500', muted: 'bg-gray-400' }
</script>

<template>
  <section ref="bar" aria-label="Ship" class="fixed inset-x-0 bottom-0 z-nav border-t border-base bg-base px-4 py-3 text-sm">
    <div class="mxa max-w-500 flex flex-wrap items-center gap-x-6 gap-y-3">
      <template v-if="run && moving">
        <RunLine :run="run" class="sm:-ml-5" />
        <p class="min-w-40 flex-1" role="status">
          {{ run.events.at(-1)?.message }}
        </p>
        <ActionButton :disabled="busy || !!run.stop_requested" @click="stop()">
          {{ run.stop_requested ? 'Stopping…' : 'Stop' }}
        </ActionButton>
      </template>

      <template v-else>
        <div class="min-w-50 flex-1">
          <p v-if="outdated">
            New commits arrived since you opened this.
          </p>
          <p v-else-if="verdict" class="flex items-center gap-2">
            <span class="h-2 w-2 shrink-0 rounded-full" :class="TONE[verdict.tone]" aria-hidden="true" />{{ verdict.text }}
          </p>
          <p v-else-if="!error" class="color-muted">
            Checking if this can merge…
          </p>
          <p v-if="run?.error && run.state !== 'done'" class="mt-1 color-muted">
            {{ run.destination === 'prod' && status?.merged ? 'Not in production' : 'Last run stopped' }}: {{ run.error }}
            <RouterLink v-if="status?.merged" to="/activity" class="color-base underline underline-offset-2">
              Open activity
            </RouterLink>
          </p>
          <p v-if="error" class="mt-1 color-error-500" role="alert">
            {{ error }}
          </p>
        </div>
        <ActionButton v-if="outdated" variant="primary" :loading="store.isLoading" @click="store.refresh()">
          Show new commits
        </ActionButton>
        <template v-else-if="verdict?.canShip">
          <span v-if="left" class="color-muted tabular-nums">{{ left }} {{ left === 1 ? 'file' : 'files' }} not reviewed</span>
          <ActionButton :disabled="busy" @click="productionOpen = true">
            Dev, then production…
          </ActionButton>
          <ActionButton variant="primary" :loading="busy" :disabled="busy" @click="act(() => ship('dev'))">
            Merge to dev
          </ActionButton>
        </template>
      </template>
    </div>
    <ProductionDialog v-model:open="productionOpen" :preview-path="`/api/preview?${query}`" :before-merge="store.diff!.title" :confirm="preview => ship('prod', preview)" />
  </section>
</template>
