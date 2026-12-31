<script setup lang="ts">
import type { RequestRef } from '../source-routes'
import type { DiffsStore } from '../stores/types'
import type { BranchPreview, RequestStatus } from './api'
import { useElementSize } from '@vueuse/core'
import { computed, onScopeDispose, ref, useTemplateRef, watch, watchEffect } from 'vue'
import { api, messageOf, requestQuery } from './api'
import { poll } from './poll'
import NextBranchDialog from './NextBranchDialog.vue'
import RunLine from './RunLine.vue'
import { isActive, loadRuns, nowDoing, runs, startRun, tookOf, useClock } from './runs'
import { verdictOf } from './verdict'

const props = defineProps<{ store: DiffsStore, request: RequestRef }>()

const query = requestQuery(props.request)
const status = ref<RequestStatus>()
const error = ref('')
const busy = ref(false)
const nextOpen = ref(false)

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
/** Where this repository's requests into the same branch last carried on to. */
const lastSecond = computed(() => runs.value.find(entry => entry.provider === props.request.provider && entry.repo === props.request.repo && entry.target === status.value?.target && entry.promote_to)?.promote_to ?? undefined)
const moving = computed(() => !!run.value && isActive(run.value))
/** Finished while they watched: show it land instead of dropping the line the moment it is done. */
const landed = ref<string>()
watch(run, (now, before) => {
  if (now?.state === 'done' && before?.id === now.id && isActive(before))
    landed.value = now.id
})
const shown = computed(() => moving.value || (!!run.value && run.value.id === landed.value))
const doing = computed(() => run.value && nowDoing(run.value))
const clock = useClock()
const took = computed(() => run.value && tookOf((moving.value ? clock.value.getTime() : run.value.updated_at) - run.value.created_at))
// The run knows about the merge seconds before the next poll would.
watch(() => run.value?.state, () => void check())

/** What is on screen is no longer what would merge. */
const outdated = computed(() => !!status.value && !status.value.merged && status.value.headSHA !== props.store.diff?.head?.sha)
const left = computed(() => props.store.diff!.files.filter(file => !props.store.reviewed.has(file.sha)).length)

async function ship(destination: 'dev' | 'prod', preview?: BranchPreview, promoteTo?: string) {
  const { provider, repo, number } = props.request
  await startRun({
    provider, repo, number: Number(number), destination,
    headSHA: props.store.diff!.head!.sha,
    ...(preview ? { confirmProduction: true, promoteTo, devSHA: preview.devSHA, prodSHA: preview.prodSHA } : {}),
  })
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

const closed = computed(() => status.value?.state === 'closed')
const setOpen = (open: boolean) => act(async () => {
  await api('/api/requests', 'PATCH', { provider: props.request.provider, repo: props.request.repo, number: Number(props.request.number), open })
  await check()
})

const markReady = () => act(async () => {
  await api('/api/requests', 'PATCH', { provider: props.request.provider, repo: props.request.repo, number: Number(props.request.number), ready: true })
  // The page's own title and icon say draft too.
  await Promise.all([check(), props.store.refresh()])
})

const canRunPipeline = computed(() => status.value?.provider === 'gitlab' && !status.value.merged && !closed.value && !outdated.value && status.value.checks.state !== 'pending')
const runPipeline = () => act(async () => {
  await api('/api/pipelines', 'POST', { provider: props.request.provider, repo: props.request.repo, number: Number(props.request.number) })
  await check()
})

const reviews = computed(() => props.store.reviews)
const mine = computed(() => !!reviews.value?.viewerLogin && reviews.value.viewerLogin === props.store.diff?.author?.name)
/** This person's last word on it: a later comment does not take an approval back. */
const approved = computed(() => reviews.value?.summaries.findLast(summary => summary.author?.login === reviews.value!.viewerLogin && summary.state !== 'commented')?.state === 'approved')
const approve = () => act(async () => {
  await reviews.value!.submitReview('APPROVE', '')
  await check()
})

const stop = () => act(async () => {
  await api(`/api/runs/${run.value!.id}/stop`, 'POST')
  await loadRuns()
})

const bar = useTemplateRef<HTMLElement>('bar')
const { height } = useElementSize(bar, undefined, { box: 'border-box' })
watchEffect(() => document.documentElement.style.setProperty('--ship-bar-height', `${height.value}px`))
onScopeDispose(() => document.documentElement.style.removeProperty('--ship-bar-height'))

const TONE = { good: 'bg-success', busy: 'bg-warning', bad: 'bg-error', muted: 'bg-gray-400' }
</script>

<template>
  <section ref="bar" aria-label="Ship" class="fixed inset-x-0 bottom-0 z-nav border-t border-default bg-default px-4 py-3 text-sm">
    <div class="mx-auto max-w-500 flex flex-wrap items-center gap-x-6 gap-y-3">
      <template v-if="run && shown">
        <RunLine :run="run" />
        <div class="min-w-40 flex-1">
          <p role="status" class="font-medium">
            {{ doing!.text }}
          </p>
          <p class="text-muted">
            <template v-if="doing!.waitingFor">Waiting for {{ doing!.waitingFor }} · </template>
            <span class="tabular-nums">{{ took }}</span>
          </p>
        </div>
        <UButton v-if="moving" color="neutral" variant="outline" :disabled="busy || !!run.stop_requested" @click="stop()">
          {{ run.stop_requested ? 'Stopping…' : 'Stop' }}
        </UButton>
      </template>

      <template v-else>
        <div class="min-w-50 flex-1">
          <p v-if="outdated">
            New commits arrived since you opened this.
          </p>
          <p v-else-if="verdict" class="flex items-center gap-2">
            <span class="h-2 w-2 shrink-0 rounded-full" :class="TONE[verdict.tone]" aria-hidden="true" />{{ verdict.text }}
          </p>
          <p v-else-if="!error" class="text-muted">
            Checking if this can merge…
          </p>
          <p v-if="run?.error && run.state !== 'done'" class="mt-1 text-muted">
            {{ run.destination === 'prod' && status?.merged ? `Not in ${run.promote_to}` : 'Last run stopped' }}: {{ run.error }}
            <RouterLink v-if="status?.merged" to="/activity" class="text-default underline underline-offset-2">
              Open activity
            </RouterLink>
          </p>
          <p v-if="error" class="mt-1 text-error" role="alert">
            {{ error }}
          </p>
        </div>
        <UButton v-if="closed" :loading="busy" :disabled="busy" @click="setOpen(true)">
          Reopen
        </UButton>
        <UButton v-else-if="status && !status.merged" color="neutral" variant="ghost" :disabled="busy" @click="setOpen(false)">
          Close
        </UButton>
        <UButton v-if="canRunPipeline" color="neutral" :variant="verdict!.canShip ? 'ghost' : 'outline'" :disabled="busy" @click="runPipeline()">
          {{ status!.checks.state === 'missing' ? 'Run pipeline' : 'Run pipeline again' }}
        </UButton>
        <span v-if="approved && !status?.merged" class="flex items-center gap-1 text-muted">
          <UIcon name="i-ph-check-circle-duotone" class="text-success" />You approved
        </span>
        <UButton v-else-if="reviews?.canWrite && !reviews.isLoading && !mine && !outdated && status?.state !== 'closed' && status && !status.merged" color="neutral" variant="outline" :disabled="busy" @click="approve()">
          {{ reviews.pendingCommentCount ? `Approve and send ${reviews.pendingCommentCount} ${reviews.pendingCommentCount === 1 ? 'comment' : 'comments'}` : 'Approve' }}
        </UButton>
        <UButton v-if="status?.draft && !status.merged && !closed" :loading="busy" :disabled="busy" @click="markReady()">
          Mark ready
        </UButton>
        <UButton v-if="outdated" :loading="store.isLoading" @click="store.refresh()">
          Show new commits
        </UButton>
        <template v-else-if="verdict?.canShip">
          <span v-if="left" class="text-muted tabular-nums">{{ left }} {{ left === 1 ? 'file' : 'files' }} not reviewed</span>
          <UButton color="neutral" variant="outline" :disabled="busy" @click="nextOpen = true">
            {{ status!.target }}, then {{ lastSecond ?? 'another branch' }}…
          </UButton>
          <UButton :loading="busy" :disabled="busy" @click="act(() => ship('dev'))">
            Merge to {{ status!.target }}
          </UButton>
        </template>
      </template>
    </div>
    <NextBranchDialog v-model:open="nextOpen" v-if="status" :from="status.target" :initial-to="lastSecond" :preview-path="to => `/api/preview?${query}&to=${encodeURIComponent(to)}`" :repository="{ provider: status.provider, repo: status.repo }" :before-merge="store.diff!.title" :confirm="(preview, to) => ship('prod', preview, to)" />
  </section>
</template>
