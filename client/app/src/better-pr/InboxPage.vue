<script setup lang="ts">
import LoadingState from '../components/LoadingState.vue'
import type { Provider, PushedBranch, RequestItem } from './api'
import { useEventListener, useLocalStorage } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'
import PrStatusIcon from '../components/diff/PrStatusIcon.vue'
import GithubAvatar from '../components/GithubAvatar.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { formatTimeAgo } from '../i18n/time-ago'
import { routeForRequest } from '../source-routes'
import { api, messageOf, reportLost, requestMark } from './api'
import AppNav from './AppNav.vue'
import type { InboxView } from './inbox'
import { inView, repoKey, shortNames } from './inbox'
import { busyKeyboard } from './keys'
import { isActive, runs } from './runs'
import { session } from './session'
import IconButton from '../components/IconButton.vue'

useDocumentTitle('Inbox')

const route = useRoute()
const query = ref(typeof route.query.repo === 'string' ? route.query.repo : '')
const items = ref<RequestItem[]>()
const pushed = ref<PushedBranch[]>([])
const allPushed = ref(false)
const problems = ref<string[]>([])
const loading = ref(false)

async function load() {
  loading.value = true
  // Only a suggestion, so it neither holds up the inbox nor reports its own errors.
  void api<{ items: PushedBranch[] }>('/api/pushed').then(({ items }) => pushed.value = items, () => {})
  try {
    const result = await api<{ items: RequestItem[], errors: string[], reconnect: Provider[] }>('/api/requests')
    items.value = result.items
    problems.value = result.errors
    reportLost(result.reconnect)
  }
  catch (error) {
    problems.value = [messageOf(error)]
  }
  finally {
    loading.value = false
  }
}
void load()

const watches = computed(() => session.value?.watches ?? [])
const isMine = (item: RequestItem) => !!session.value?.identities?.some(identity => identity.provider === item.provider && identity.login === item.author)
const matches = (text: string) => query.value.toLowerCase().split(/\s+/).every(word => text.toLowerCase().includes(word))
/** Remembered between visits: most days are spent in one repository. */
const picked = useLocalStorage('better-pr:inbox-repo', '')
const view = useLocalStorage<InboxView>('better-pr:inbox-view', 'ready')
const inRepo = (item: { provider: Provider, repo: string }) => !picked.value || repoKey(item) === picked.value
// A repository no longer followed falls back to all of them.
const repoButtons = computed(() => {
  const names = shortNames(watches.value.map(watch => watch.path))
  return watches.value.map(watch => ({ key: repoKey(watch), path: watch.path, name: names.get(watch.path)!,
    count: (items.value ?? []).filter(item => repoKey(item) === repoKey(watch) && inView(item, view.value)).length }))
})
const pickedName = computed(() => repoButtons.value.find(repo => repo.key === picked.value)?.name)
if (picked.value && !watches.value.some(watch => repoKey(watch) === picked.value))
  picked.value = ''
const viewTabs = computed(() => (['ready', 'drafts', 'all'] as const).map(value => ({ value, label: `${{ ready: 'Ready', drafts: 'Drafts', all: 'All' }[value]} ${(items.value ?? []).filter(item => inRepo(item) && inView(item, value)).length}` })))

const search = useTemplateRef<{ inputRef: HTMLInputElement }>('search')
useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  if (event.key === '/' && !busyKeyboard(event)) {
    event.preventDefault()
    search.value?.inputRef.focus()
  }
})

const ready = computed(() => pushed.value.filter(item => inRepo(item) && matches(`${item.title} ${item.repo} ${item.branch}`)))
const sections = computed(() => {
  const found = (items.value ?? [])
    .filter(item => inRepo(item) && inView(item, view.value) && matches(`${item.title} ${item.repo} ${item.author} ${requestMark(item.provider, item.number)}`))
    .sort((a, b) => Number(a.draft) - Number(b.draft) || b.updatedAt.localeCompare(a.updatedAt))
  return [
    { label: 'Yours', items: found.filter(isMine) },
    { label: 'Team', items: found.filter(item => !isMine(item)) },
  ].filter(section => section.items.length)
})

const isShipping = (item: RequestItem) => runs.value.some(run => isActive(run) && run.provider === item.provider && run.repo === item.repo && run.number === item.number)
</script>

<template>
  <AppNav />
  <main class="mx-auto max-w-5xl w-full flex flex-col gap-5 px-4 py-5">
    <div class="flex items-center gap-2">
      <UInput ref="search" v-model="query" type="search" icon="i-ph-magnifying-glass" placeholder="Search title, repository or author" class="flex-1">
        <template v-if="!query" #trailing>
          <UKbd value="/" />
        </template>
      </UInput>
      <IconButton icon="i-ph-arrows-clockwise-duotone" label="Refresh" :class="loading && 'animate-spin'" @click="load()" />
      <UButton v-if="watches.length" to="/new" icon="i-ph-plus">
        New request
      </UButton>
    </div>

    <div v-if="watches.length && items" class="flex flex-wrap items-center justify-between gap-2">
      <nav v-if="watches.length > 1" aria-label="Repositories" class="flex flex-wrap gap-1">
        <UButton size="sm" color="neutral" :variant="picked ? 'ghost' : 'soft'" :aria-pressed="!picked" @click="picked = ''">
          All
        </UButton>
        <UButton v-for="repo in repoButtons" :key="repo.key" size="sm" color="neutral" :variant="picked === repo.key ? 'soft' : 'ghost'" :aria-pressed="picked === repo.key" :title="repo.path" @click="picked = repo.key">
          {{ repo.name }} <span class="text-muted tabular-nums">{{ repo.count }}</span>
        </UButton>
      </nav>
      <UTabs v-model="view" :items="viewTabs" :content="false" size="sm" class="ml-auto w-max" />
    </div>

    <p v-for="problem in problems" :key="problem" class="text-sm text-error" role="alert">
      {{ problem }}
    </p>
    <LoadingState v-if="!items && loading" text="Loading open requests…" class="py-12" />
    <UEmpty v-else-if="!watches.length" variant="naked" icon="i-ph-git-pull-request-duotone" title="No repositories yet" class="py-12" description="Pick the repositories you review. Their open requests show up here.">
      <template #actions>
        <UButton to="/workspace">
          Add repositories
        </UButton>
      </template>
    </UEmpty>
    <UEmpty v-else-if="items && !sections.length && !ready.length" variant="naked" icon="i-ph-check-circle-duotone" :title="query ? 'Nothing matches that search' : `No ${{ ready: 'ready requests', drafts: 'drafts', all: 'open requests' }[view]}${pickedName ? ` in ${pickedName}` : ''}`" class="py-12">
      <template v-if="query" #actions>
        <UButton color="neutral" variant="outline" @click="query = ''">
          Clear search
        </UButton>
      </template>
    </UEmpty>

    <section v-for="section in sections" :key="section.label">
      <h2 class="mb-2 text-sm font-semibold">
        {{ section.label }} <span class="font-normal text-muted tabular-nums">{{ section.items.length }}</span>
      </h2>
      <ul class="overflow-hidden border border-default rounded-lg">
        <li v-for="item in section.items" :key="`${item.provider}:${item.repo}:${item.number}`" class="border-b border-default last:border-b-0">
          <RouterLink :to="routeForRequest(item.provider, item.repo, item.number)" class="flex items-start gap-3 px-4 py-3 hover:bg-elevated/60">
            <PrStatusIcon :state="item.draft ? 'draft' : 'open'" class="mt-0.5" />
            <span class="min-w-0 flex flex-1 flex-col gap-0.5">
              <span class="break-words font-medium leading-snug">{{ item.title }}</span>
              <span class="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                <span>{{ item.repo }} {{ requestMark(item.provider, item.number) }}</span>
                <span aria-hidden="true">·</span>
                <span>into {{ item.target }}</span>
                <template v-if="item.author && section.label === 'Team'">
                  <span aria-hidden="true">·</span>
                  <span class="inline-flex items-center gap-1"><GithubAvatar :login="item.author" :avatar-url="item.avatarURL" :size="14" />{{ item.author }}</span>
                </template>
              </span>
            </span>
            <span class="shrink-0 pt-0.5 text-xs text-muted">
              <span v-if="isShipping(item)" class="text-primary">Shipping</span>
              <time v-else :datetime="item.updatedAt">{{ formatTimeAgo(new Date(item.updatedAt), 'en') }}</time>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>

    <section v-if="ready.length">
      <h2 class="mb-2 text-sm font-semibold">
        Pushed, no request yet <span class="font-normal text-muted tabular-nums">{{ ready.length }}</span>
      </h2>
      <ul class="overflow-hidden border border-default rounded-lg">
        <li v-for="item in allPushed ? ready : ready.slice(0, 5)" :key="`${item.provider}:${item.repo}:${item.branch}`" class="border-b border-default last:border-b-0">
          <RouterLink :to="{ path: '/new', query: { repo: `${item.provider}:${item.repo}`, from: item.branch } }" class="flex items-start gap-3 px-4 py-3 hover:bg-elevated/60">
            <UIcon name="i-ph-git-branch-duotone" class="mt-0.5 size-4 shrink-0 text-muted" />
            <span class="min-w-0 flex flex-1 flex-col gap-0.5">
              <span class="break-words font-medium leading-snug">{{ item.title }}</span>
              <span class="break-all text-xs text-muted">{{ item.repo }} · {{ item.branch }}</span>
            </span>
            <time :datetime="item.updatedAt" class="shrink-0 pt-0.5 text-xs text-muted">{{ formatTimeAgo(new Date(item.updatedAt), 'en') }}</time>
          </RouterLink>
        </li>
      </ul>
      <UButton v-if="ready.length > 5 && !allPushed" color="neutral" variant="link" class="mt-1" @click="allPushed = true">
        Show all {{ ready.length }}
      </UButton>
    </section>
  </main>
</template>
