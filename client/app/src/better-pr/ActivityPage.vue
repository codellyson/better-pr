<script setup lang="ts">
import type { BranchPreview, Run } from './api'
import { computed, reactive, ref } from 'vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { formatTimeAgo } from '../i18n/time-ago'
import { routeForRequest } from '../source-routes'
import { api, messageOf, requestMark } from './api'
import AppNav from './AppNav.vue'
import NextBranchDialog from './NextBranchDialog.vue'
import RunLine from './RunLine.vue'
import { isActive, loadRuns, runs, runsError } from './runs'
import { session } from './session'

useDocumentTitle('Activity')
void loadRuns()

const sections = computed(() => [
  { label: 'In motion', runs: runs.value.filter(isActive) },
  { label: 'Finished', runs: runs.value.filter(run => !isActive(run)) },
].filter(section => section.runs.length))

const errors = reactive<Record<string, string>>({})
const busy = ref('')
async function act(run: Run, action: 'stop' | 'recheck') {
  busy.value = run.id
  delete errors[run.id]
  try {
    await api(`/api/runs/${run.id}/${action}`, 'POST')
  }
  catch (reason) {
    errors[run.id] = messageOf(reason)
  }
  await loadRuns()
  busy.value = ''
}

// Both mirror what the server allows, so a button never leads to a refusal it could have predicted.
const me = computed(() => session.value?.member)
const canResume = (run: Run) => ['needs_confirmation', 'failed'].includes(run.state) && run.destination === 'prod' && !!run.merged_sha && !run.promotion_sha && !run.stop_requested && run.started_by === me.value?.id
const canRecheck = (run: Run) => run.state === 'failed' && !!run.merged_sha && (run.destination === 'dev' || !!run.promotion_sha)

const resuming = ref<Run>()
const resumeOpen = ref(false)
async function resume(preview: BranchPreview) {
  await api(`/api/runs/${resuming.value!.id}/confirm`, 'POST', { confirmProduction: true, devSHA: preview.devSHA, prodSHA: preview.prodSHA })
  await loadRuns()
}
</script>

<template>
  <AppNav />
  <main class="page flex flex-col gap-6 py-6">
    <div class="flex items-center justify-between gap-2">
      <h1 class="flex min-h-8 items-center text-lg font-semibold">
        Activity
      </h1>
      <UButton v-if="session?.watches?.some(watch => watch.provider === 'gitlab')" to="/pipelines" color="neutral" variant="outline" icon="i-ph-play-duotone">
        Run pipeline
      </UButton>
    </div>
    <p v-if="runsError" class="text-sm text-error" role="alert">
      {{ runsError }}
    </p>
    <UEmpty v-if="!runs.length && !runsError" variant="naked" icon="i-ph-path-duotone" title="Nothing shipped yet" class="py-12" description="Merge a request and its progress shows up here.">
    </UEmpty>
    <section v-for="section in sections" :key="section.label">
      <h2 class="mb-2 text-sm font-semibold">
        {{ section.label }}
      </h2>
      <ul class="border border-default rounded-lg">
        <li v-for="run in section.runs" :key="run.id" class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-default px-4 py-3 text-sm last:border-b-0">
          <div class="min-w-60 flex-1">
            <RouterLink :to="routeForRequest(run.provider, run.repo, run.number)" class="font-medium hover:underline">
              {{ run.title }}
            </RouterLink>
            <p class="mt-1 text-xs text-muted">
              {{ run.repo }} {{ requestMark(run.provider, run.number) }} · {{ run.startedByName }} · {{ formatTimeAgo(new Date(run.created_at), 'en') }}
            </p>
            <p class="mt-1" :class="run.state === 'failed' && 'text-error'">
              {{ errors[run.id] ?? run.events.at(-1)?.message }}
            </p>
          </div>
          <div v-if="run.canManage" class="flex gap-2 empty:hidden">
            <UButton color="neutral" variant="outline" v-if="isActive(run)" size="sm" :disabled="busy === run.id || !!run.stop_requested" @click="act(run, 'stop')">
              {{ run.stop_requested ? 'Stopping…' : 'Stop' }}
            </UButton>
            <UButton color="neutral" variant="outline" v-if="canResume(run)" size="sm" @click="resuming = run; resumeOpen = true">
              Continue to {{ run.promote_to }}…
            </UButton>
            <UButton color="neutral" variant="outline" v-else-if="canRecheck(run)" size="sm" :disabled="busy === run.id" @click="act(run, 'recheck')">
              Check again
            </UButton>
          </div>
          <!-- Last, so the lines share an edge whether or not a row has a button. -->
          <RunLine :run="run" />
        </li>
      </ul>
    </section>
    <NextBranchDialog v-if="resuming" v-model:open="resumeOpen" :from="resuming.target" :initial-to="resuming.promote_to!" :preview-path="() => `/api/runs/${resuming!.id}/preview`" :confirm="resume" />
  </main>
</template>
