<script setup lang="ts">
import type { Provider, RequestItem } from './api'
import type { Commit } from './new-request'
import { useLocalStorage } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import LoadingState from '../components/LoadingState.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { routeForRequest } from '../source-routes'
import { api, messageOf, repoQuery } from './api'
import AppNav from './AppNav.vue'
import BranchSelect from './BranchSelect.vue'
import { draftFrom } from './new-request'
import { session } from './session'

useDocumentTitle('New request')
const router = useRouter()

const repositories = computed(() => (session.value?.watches ?? []).map(watch => ({
  ...watch,
  label: watch.path,
  value: `${watch.provider}:${watch.path}`,
  icon: watch.provider === 'gitlab' ? 'i-ph-gitlab-logo-duotone' : 'i-ph-github-logo-duotone',
})))
const last = useLocalStorage('better-pr:last-repository', '')
const chosen = ref((repositories.value.find(repo => repo.value === last.value) ?? repositories.value[0])?.value)
const repository = computed(() => repositories.value.find(repo => repo.value === chosen.value))
const where = computed(() => repository.value && { provider: repository.value.provider as Provider, repo: repository.value.path })
const noun = computed(() => where.value?.provider === 'gitlab' ? 'merge request' : 'pull request')

const from = ref<string>()
const to = ref<string>()
const title = ref('')
const description = ref('')
const draft = ref(false)
const error = ref('')
const busy = ref(false)

watch(where, async (repo) => {
  from.value = to.value = undefined
  if (!repo)
    return
  try {
    const { defaultBranch } = await api<{ defaultBranch: string }>(`/api/repository?${repoQuery(repo)}`)
    // Slower than the person, or than their next choice of repository.
    if (repo === where.value && !to.value)
      to.value = defaultBranch
  }
  catch (reason) {
    if (repo === where.value)
      error.value = messageOf(reason)
  }
}, { immediate: true })

const commits = ref<Commit[]>()
const comparing = ref(false)
// Filled in for the person, until they write something themselves.
let offered = { title: '', description: '' }
let asked = 0
async function compare() {
  const turn = ++asked
  commits.value = undefined
  comparing.value = false
  error.value = ''
  if (!where.value || !from.value || !to.value || from.value === to.value)
    return
  comparing.value = true
  try {
    const result = await api<{ commits: Commit[] }>(`/api/compare?${repoQuery(where.value)}&from=${encodeURIComponent(from.value)}&to=${encodeURIComponent(to.value)}`)
    if (turn !== asked)
      return
    commits.value = result.commits
    const next = draftFrom(from.value, result.commits)
    if (title.value === offered.title)
      title.value = next.title
    if (description.value === offered.description)
      description.value = next.description
    offered = next
  }
  catch (reason) {
    if (turn === asked)
      error.value = messageOf(reason)
  }
  finally {
    if (turn === asked)
      comparing.value = false
  }
}
watch([from, to], compare)

async function create() {
  busy.value = true
  error.value = ''
  try {
    const made = await api<RequestItem>('/api/requests', 'POST', { ...where.value, from: from.value, to: to.value, title: title.value, description: description.value, draft: draft.value })
    last.value = chosen.value!
    await router.push(routeForRequest(made.provider, made.repo, made.number))
  }
  catch (reason) {
    error.value = messageOf(reason)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <AppNav />
  <main class="mx-auto max-w-3xl w-full px-4 py-5">
    <UEmpty v-if="!repositories.length" variant="naked" icon="i-ph-git-pull-request-duotone" title="No repositories yet" class="py-12" description="Add a repository first, then open requests in it from here.">
      <template #actions>
        <UButton to="/workspace">
          Add repositories
        </UButton>
      </template>
    </UEmpty>
    <form v-else class="flex flex-col gap-5" @submit.prevent="create()">
      <h1 class="text-lg font-semibold">
        New {{ noun }}
      </h1>
      <UFormField label="Repository">
        <USelectMenu v-model="chosen" :items="repositories" value-key="value" :icon="repository?.icon" :search-input="{ placeholder: 'Search your repositories' }" :disabled="busy" class="w-full" />
      </UFormField>
      <div v-if="where" class="grid gap-4 sm:grid-cols-2">
        <UFormField label="From">
          <BranchSelect v-model="from" v-bind="where" :exclude="to" :disabled="busy" />
        </UFormField>
        <UFormField label="Into">
          <BranchSelect v-model="to" v-bind="where" :exclude="from" :disabled="busy" />
        </UFormField>
      </div>

      <LoadingState v-if="comparing" text="Comparing the branches…" />
      <template v-if="commits?.length">
        <div>
          <h2 class="mb-1 text-sm font-medium">
            Commits <span class="font-normal text-muted tabular-nums">{{ commits.length }}</span>
          </h2>
          <ul class="max-h-48 overflow-auto border border-default rounded-md text-sm">
            <li v-for="commit in commits" :key="commit.sha" class="flex gap-2 border-b border-default px-3 py-1.5 last:border-b-0">
              <code class="text-muted">{{ commit.sha.slice(0, 7) }}</code><span class="min-w-0 break-words">{{ commit.title }}</span>
            </li>
          </ul>
        </div>
        <UFormField label="Title" required>
          <UInput v-model="title" :disabled="busy" class="w-full" />
        </UFormField>
        <UFormField label="Description">
          <UTextarea v-model="description" :rows="6" autoresize :maxrows="20" :disabled="busy" class="w-full" />
        </UFormField>
        <UCheckbox v-model="draft" label="Draft" description="It can't merge until you mark it ready." :disabled="busy" />
      </template>
      <p v-else-if="commits" class="text-sm text-muted">
        {{ to }} already has everything on {{ from }}.
      </p>

      <p v-if="error" class="text-sm text-error" role="alert">
        {{ error }}
        <button v-if="!commits && from && to" type="button" class="underline underline-offset-2" @click="compare()">
          Try again
        </button>
      </p>
      <div class="flex justify-end gap-2">
        <UButton color="neutral" variant="outline" to="/" :disabled="busy">
          Cancel
        </UButton>
        <UButton type="submit" :loading="busy" :disabled="busy || !commits?.length || !title.trim()">
          Create {{ noun }}
        </UButton>
      </div>
    </form>
  </main>
</template>
