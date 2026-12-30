<script setup lang="ts">
import type { Pipeline } from './api'
import { useLocalStorage } from '@vueuse/core'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import LoadingState from '../components/LoadingState.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { formatTimeAgo } from '../i18n/time-ago'
import { api, messageOf, repoQuery } from './api'
import AppNav from './AppNav.vue'
import BranchSelect from './BranchSelect.vue'
import { repoKey } from './inbox'
import { poll } from './poll'
import { session } from './session'

useDocumentTitle('Pipelines')

const repositories = computed(() => (session.value?.watches ?? []).filter(watch => watch.provider === 'gitlab')
  .map(watch => ({ label: watch.path, value: repoKey(watch), repo: watch.path })))
const last = useLocalStorage('better-pr:last-pipeline-repository', '')
const has = (key: unknown) => repositories.value.some(repo => repo.value === key)
const chosen = ref([useRoute().query.repo as string, last.value].find(has) ?? repositories.value[0]?.value)
const where = computed(() => {
  const found = repositories.value.find(repo => repo.value === chosen.value)
  return found && { provider: 'gitlab' as const, repo: found.repo }
})

// Never preselected: on some branches a pipeline deploys.
const branch = ref<string>()
const pipelines = ref<Pipeline[]>()
const listError = ref('')
const error = ref('')
const busy = ref(false)

const moving = (pipeline: Pipeline) => pipeline.state === 'pending'
const { now: load, stop } = poll(async () => {
  const repo = where.value
  if (!repo)
    return
  try {
    const { items } = await api<{ items: Pipeline[] }>(`/api/pipelines?${repoQuery(repo)}`)
    // Another repository may have been picked while this one was loading.
    if (repo !== where.value)
      return
    pipelines.value = items
    listError.value = ''
  }
  catch (reason) {
    if (repo === where.value)
      listError.value = messageOf(reason)
  }
}, () => pipelines.value?.some(moving) ? 5_000 : 30_000)
onScopeDispose(stop)

watch(where, () => {
  branch.value = pipelines.value = undefined
  error.value = listError.value = ''
  void load()
})

async function run() {
  busy.value = true
  error.value = ''
  try {
    await api('/api/pipelines', 'POST', { ...where.value, branch: branch.value })
    last.value = chosen.value!
    await load()
  }
  catch (reason) {
    error.value = messageOf(reason)
  }
  finally {
    busy.value = false
  }
}

const STATUS: Record<string, string> = { success: 'Passed', failed: 'Failed', canceled: 'Canceled', skipped: 'Skipped', manual: 'Waiting for a manual step', running: 'Running', scheduled: 'Scheduled' }
const TONE: Record<Pipeline['state'], string> = { passed: 'bg-success', failed: 'bg-error', pending: 'bg-warning motion-safe:animate-pulse', manual: 'bg-gray-400', skipped: 'bg-gray-400' }
</script>

<template>
  <AppNav />
  <main class="page py-6">
    <UEmpty v-if="!repositories.length" variant="naked" icon="i-ph-play-circle-duotone" title="No GitLab repositories yet" class="py-12" description="Add a GitLab repository first, then run its pipelines from here.">
      <template #actions>
        <UButton to="/workspace">
          Add repositories
        </UButton>
      </template>
    </UEmpty>
    <div v-else class="max-w-3xl flex flex-col gap-8">
      <form class="flex flex-col gap-6" @submit.prevent="run()">
        <h1 class="flex min-h-8 items-center text-lg font-semibold">
          Run a pipeline
        </h1>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Repository">
            <USelectMenu v-model="chosen" :items="repositories" value-key="value" icon="i-ph-gitlab-logo-duotone" :search-input="{ placeholder: 'Search your repositories' }" :disabled="busy" class="w-full" />
          </UFormField>
          <UFormField v-if="where" label="Branch">
            <BranchSelect v-model="branch" v-bind="where" :disabled="busy" />
          </UFormField>
        </div>
        <p v-if="error" class="text-sm text-error" role="alert">
          {{ error }}
        </p>
        <div class="flex justify-end">
          <UButton type="submit" :loading="busy" :disabled="busy || !branch">
            {{ branch ? `Run on ${branch}` : 'Run pipeline' }}
          </UButton>
        </div>
      </form>

      <section>
        <h2 class="mb-2 text-sm font-semibold">
          Latest pipelines
        </h2>
        <p v-if="listError" class="text-sm text-error" role="alert">
          {{ listError }}
        </p>
        <LoadingState v-else-if="!pipelines" text="Loading pipelines…" class="py-6" />
        <p v-else-if="!pipelines.length" class="text-sm text-muted">
          None have run here yet.
        </p>
        <ul v-if="pipelines?.length" class="overflow-hidden border border-default rounded-lg">
          <li v-for="pipeline in pipelines" :key="pipeline.id" class="border-b border-default last:border-b-0">
            <a :href="pipeline.url" target="_blank" rel="noopener" class="flex items-center gap-3 px-4 py-3 text-sm hover:bg-elevated/60">
              <span class="size-2 shrink-0 rounded-full" :class="TONE[pipeline.state]" aria-hidden="true" />
              <span class="min-w-0 flex flex-1 flex-col gap-1">
                <span class="break-all font-medium">{{ pipeline.request ? `Request !${pipeline.request}` : pipeline.branch }}</span>
                <span class="text-xs text-muted">{{ STATUS[pipeline.status] ?? 'Waiting to start' }} · #{{ pipeline.id }}</span>
              </span>
              <time :datetime="pipeline.createdAt" class="shrink-0 text-xs text-muted">{{ formatTimeAgo(new Date(pipeline.createdAt), 'en') }}</time>
            </a>
          </li>
        </ul>
      </section>
    </div>
  </main>
</template>
