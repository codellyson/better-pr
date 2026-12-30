<script setup lang="ts">
import type { InboxView } from './inbox'
import type { PushedBranch, RequestItem, RequestStatus } from './api'
import type { Watch } from './session'
import { useEventListener, useLocalStorage } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PrStatusIcon from '../components/diff/PrStatusIcon.vue'
import GithubAvatar from '../components/GithubAvatar.vue'
import IconButton from '../components/IconButton.vue'
import LoadingState from '../components/LoadingState.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { formatTimeAgo } from '../i18n/time-ago'
import { routeForRequest } from '../source-routes'
import { api, messageOf, requestMark, requestQuery } from './api'
import AppNav from './AppNav.vue'
import { inView, linkedRequest, personKey, repoKey, shortNames } from './inbox'
import { busyKeyboard } from './keys'
import { loadRequests, requestProblems as problems, requests as items, requestsLoading as loading } from './requests'
import { isActive, runs, startRun } from './runs'
import { isMine, session, setPinned } from './session'
import SidebarChoice from './SidebarChoice.vue'
import { verdictOf } from './verdict'

useDocumentTitle('Inbox')

const route = useRoute()
const router = useRouter()
const query = ref('')
const pushed = ref<PushedBranch[]>([])
const allPushed = ref(false)

function load() {
  // Only a suggestion, so it neither holds up the inbox nor reports its own errors.
  void api<{ items: PushedBranch[] }>('/api/pushed').then(({ items }) => pushed.value = items, () => {})
  void loadRequests()
}
load()

const watches = computed(() => session.value?.watches ?? [])
const matches = (text: string) => query.value.toLowerCase().split(/\s+/).every(word => text.toLowerCase().includes(word))
/** A repository or a person, remembered between visits: most days are spent in one repository. */
const picked = useLocalStorage('better-pr:inbox-repo', '')
const view = useLocalStorage<InboxView>('better-pr:inbox-view', 'ready')
const inPicked = (item: RequestItem) => !picked.value || repoKey(item) === picked.value || personKey(item) === picked.value

const cameFrom = watches.value.find(watch => watch.path === route.query.repo)
if (cameFrom)
  picked.value = repoKey(cameFrom)

interface Choice { key: string, name: string, count: number, title?: string, icon?: string, person?: RequestItem, watch?: Watch }
const countOf = (is: (item: RequestItem) => boolean) => (items.value ?? []).filter(item => is(item) && inView(item, view.value)).length
const repositories = computed<Choice[]>(() => {
  const names = shortNames(watches.value.map(watch => watch.path))
  return watches.value.map(watch => ({ watch, key: repoKey(watch), title: watch.path, name: names.get(watch.path)!, icon: watch.provider === 'gitlab' ? 'i-ph-gitlab-logo-duotone' : 'i-ph-github-logo-duotone', count: countOf(item => repoKey(item) === repoKey(watch)) }))
    .sort((a, b) => a.name.localeCompare(b.name))
})
const people = computed<Choice[]>(() => {
  const found = new Map((items.value ?? []).filter(item => item.author && !isMine(item)).map(item => [personKey(item), item]))
  return [...found].map(([key, person]) => ({ key, person, name: person.author!, count: countOf(item => personKey(item) === key) })).sort((a, b) => a.name.localeCompare(b.name))
})
const quietShown = ref(false)
/** Those with nothing to show fold away, except the picked one and pinned ones. */
const groups = computed(() => {
  const busy = (choice: Choice) => choice.count > 0 || choice.key === picked.value
  const unpinned = repositories.value.filter(choice => !choice.watch!.pinned)
  return [
    { label: 'Pinned', choices: repositories.value.filter(choice => choice.watch!.pinned), quiet: 0 },
    { label: 'Repositories', choices: unpinned.filter(choice => busy(choice) || quietShown.value), quiet: unpinned.filter(choice => !busy(choice)).length },
    { label: 'People', choices: people.value.filter(busy), quiet: 0 },
  ].filter(group => group.choices.length || group.quiet)
})
const everything = computed<Choice>(() => ({ key: '', name: 'Everything', icon: 'i-ph-tray-duotone', count: countOf(() => true) }))
const pickedChoice = computed(() => [...repositories.value, ...people.value].find(choice => choice.key === picked.value))
// A person with nothing open right now is no choice, but still filters the list.
const pickedName = computed(() => pickedChoice.value?.name ?? picked.value.split(':')[1])
const toast = useToast()
const togglePin = (watch: Watch) => setPinned(watch, watch.pinned ? 0 : 1).catch(error => toast.add({ title: messageOf(error), color: 'error' }))
const phoneChoices = computed(() => [[everything.value], ...groups.value.map(group => [{ type: 'label' as const, name: group.label, key: group.label }, ...group.choices])]
  .map(group => group.map(choice => ({ ...choice, label: 'count' in choice ? `${choice.name} ${choice.count}` : choice.name }))))
// A repository no longer followed falls back to all of them. A person may only be out of open requests for now.
if (/^git(?:hub|lab):/.test(picked.value) && !watches.value.some(watch => repoKey(watch) === picked.value))
  picked.value = ''
const viewTabs = computed(() => (['ready', 'drafts', 'all'] as const).map(value => ({ value, label: `${{ ready: 'Ready', drafts: 'Drafts', all: 'All' }[value]} ${(items.value ?? []).filter(item => inPicked(item) && inView(item, value)).length}` })))

const search = useTemplateRef<{ inputRef: HTMLInputElement }>('search')
useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  if (event.key === '/' && !busyKeyboard(event)) {
    event.preventDefault()
    search.value?.inputRef.focus()
  }
})

const linked = computed(() => linkedRequest(query.value))
const ready = computed(() => pushed.value.filter(item => query.value ? matches(`${item.title} ${item.repo} ${item.branch}`) : !picked.value || repoKey(item) === picked.value))
const sections = computed(() => {
  // Someone who searches wants it found, whichever repository or tab it is in.
  const found = (items.value ?? [])
    .filter(item => query.value ? matches(`${item.title} ${item.repo} ${item.source} ${item.author} ${requestMark(item.provider, item.number)}`) : inPicked(item) && inView(item, view.value))
    .sort((a, b) => Number(!!a.draft) - Number(!!b.draft) || b.updatedAt.localeCompare(a.updatedAt))
  return [
    { label: 'Yours', items: found.filter(isMine) },
    { label: 'Team', items: found.filter(item => !isMine(item)) },
  ].filter(section => section.items.length)
})
/** Enter opens the pasted link, or else the first match. */
function openFirst() {
  const first = linked.value ?? (query.value ? sections.value[0]?.items[0] : undefined)
  if (first)
    void router.push(routeForRequest(first.provider, first.repo, first.number))
}

const keyOf = (item: RequestItem) => `${item.provider}:${item.repo}:${item.number}`
/** The list is read once a minute, so a merged request stays in it for a while. */
function shippingState(item: RequestItem) {
  const its = runs.value.filter(run => run.provider === item.provider && run.repo === item.repo && run.number === item.number)
  return its.some(isActive) ? 'Shipping' : its.some(run => run.merged_sha) ? 'Merged' : undefined
}

const starting = ref(new Set<string>())
async function ship(item: RequestItem) {
  starting.value.add(keyOf(item))
  try {
    const verdict = verdictOf(await api<RequestStatus>(`/api/status?${requestQuery(item)}`))
    if (!verdict.canShip)
      throw new Error(verdict.text)
    const { provider, repo, number, headSHA } = item
    await startRun({ provider, repo, number, headSHA, destination: 'dev' })
  }
  catch (error) {
    toast.add({ title: `${requestMark(item.provider, item.number)} did not ship`, description: messageOf(error), color: 'error' })
    void loadRequests()
  }
  finally {
    starting.value.delete(keyOf(item))
  }
}
</script>

<template>
  <AppNav />
  <div class="page flex items-start gap-4 lg:gap-6">
    <aside v-if="watches.length && items" class="sticky top-[calc(3rem+1px)] h-[calc(100dvh-3rem-1px)] w-52 shrink-0 overflow-y-auto border-r border-default py-6 pr-4 lg:w-62 lg:pr-6 max-md:hidden">
      <nav aria-label="Filter requests" class="flex flex-col gap-6">
        <SidebarChoice :choice="everything" :picked="!picked" @pick="picked = ''" />
        <section v-for="group in groups" :key="group.label" class="flex flex-col">
          <h2 class="mb-1 px-2.5 text-xs font-medium text-muted">
            {{ group.label }}
          </h2>
          <SidebarChoice v-for="choice in group.choices" :key="choice.key" :choice="choice" :picked="picked === choice.key" @pick="picked = choice.key" @pin="togglePin(choice.watch!)" />
          <UButton v-if="group.quiet" color="neutral" variant="link" :aria-expanded="quietShown" @click="quietShown = !quietShown">
            {{ quietShown ? 'Hide empty' : `${group.quiet} with nothing open` }}
          </UButton>
        </section>
      </nav>
    </aside>
    <main class="min-w-0 flex flex-1 flex-col gap-6 py-6">
      <div class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <h1 class="mr-auto flex min-h-8 items-center text-lg font-semibold" :class="{ 'max-md:sr-only': watches.length && items && !query }">
            {{ query ? 'Search' : pickedName ?? 'Everything' }}
          </h1>
          <USelectMenu v-if="watches.length && items && !query" v-model="picked" :items="phoneChoices" value-key="key" :search-input="false" aria-label="Filter requests" class="min-w-0 flex-1 md:hidden" />
          <IconButton v-if="pickedChoice?.watch && items && !query" :icon="pickedChoice.watch.pinned ? 'i-ph-push-pin-slash-duotone' : 'i-ph-push-pin-duotone'" :label="`${pickedChoice.watch.pinned ? 'Unpin' : 'Pin'} ${pickedName}`" class="md:hidden" @click="togglePin(pickedChoice.watch)" />
          <IconButton icon="i-ph-arrows-clockwise-duotone" label="Refresh" :class="loading && 'animate-spin'" @click="load()" />
          <!-- Phones have no room for it here. Activity has one too. -->
          <UButton v-if="watches.some(watch => watch.provider === 'gitlab')" :to="{ path: '/pipelines', query: { repo: picked || undefined } }" color="neutral" variant="outline" icon="i-ph-play-duotone" class="max-md:hidden">
            Run pipeline
          </UButton>
          <UButton v-if="watches.length" :to="{ path: '/new', query: { repo: picked || undefined } }" icon="i-ph-plus">
            New request
          </UButton>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <UInput ref="search" v-model="query" type="search" icon="i-ph-magnifying-glass" placeholder="Search everything, or paste a link" class="min-w-60 flex-1" @keydown.enter="openFirst()">
            <template v-if="!query" #trailing>
              <UKbd value="/" />
            </template>
          </UInput>
          <UTabs v-if="watches.length && items && !query" v-model="view" :items="viewTabs" :content="false" size="sm" class="w-max" :ui="{ list: 'p-0.5', indicator: 'inset-y-0.5' }" />
        </div>
      </div>

      <RouterLink v-if="linked" :to="routeForRequest(linked.provider, linked.repo, linked.number)" class="flex items-center gap-3 border border-default rounded-lg px-4 py-3 text-sm font-medium hover:bg-elevated/60">
        <UIcon name="i-ph-arrow-right" class="size-4 shrink-0 text-primary" />
        <span class="min-w-0 flex-1 break-words">Open {{ linked.repo }} {{ requestMark(linked.provider, linked.number) }}</span>
        <UKbd value="enter" />
      </RouterLink>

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
      <UEmpty v-else-if="items && !sections.length && !ready.length && !linked" variant="naked" icon="i-ph-check-circle-duotone" :title="query ? 'Nothing matches that search' : `No ${{ ready: 'ready requests', drafts: 'drafts', all: 'open requests' }[view]}${pickedName ? ` ${picked.startsWith('@') ? 'from' : 'in'} ${pickedName}` : ''}`" class="py-12">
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
          <li v-for="item in section.items" :key="keyOf(item)" class="flex items-center border-b border-default last:border-b-0 hover:bg-elevated/60">
            <RouterLink :to="routeForRequest(item.provider, item.repo, item.number)" class="min-w-0 flex flex-1 items-start gap-3 px-4 py-3">
              <PrStatusIcon :state="item.draft ? 'draft' : 'open'" class="mt-0.5 size-4" />
              <span class="min-w-0 flex flex-1 flex-col gap-1">
                <span class="break-words text-sm font-medium">{{ item.title }}</span>
                <span class="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                  <span>{{ item.repo }} {{ requestMark(item.provider, item.number) }}</span>
                  <span aria-hidden="true">·</span>
                  <span>into {{ item.target }}</span>
                  <template v-if="item.author && section.label === 'Team'">
                    <span aria-hidden="true">·</span>
                    <span class="inline-flex items-center gap-1"><GithubAvatar :login="item.author" :avatar-url="item.avatarURL" :size="16" />{{ item.author }}</span>
                  </template>
                </span>
              </span>
              <time :datetime="item.updatedAt" class="shrink-0 self-center text-xs text-muted">{{ formatTimeAgo(new Date(item.updatedAt), 'en') }}</time>
            </RouterLink>
            <span v-if="section.items.some(other => !other.draft)" class="w-18 flex shrink-0 justify-end pr-4 text-xs">
              <span v-if="shippingState(item)" role="status" class="text-primary">{{ shippingState(item) }}</span>
              <UButton v-else-if="!item.draft" color="neutral" variant="outline" size="xs" :loading="starting.has(keyOf(item))" :title="`Merge into ${item.target}`" :aria-label="`Ship ${requestMark(item.provider, item.number)} into ${item.target}`" @click="ship(item)">
                Ship
              </UButton>
            </span>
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
              <span class="min-w-0 flex flex-1 flex-col gap-1">
                <span class="break-words text-sm font-medium">{{ item.title }}</span>
                <span class="break-all text-xs text-muted">{{ item.repo }} · {{ item.branch }}</span>
              </span>
              <time :datetime="item.updatedAt" class="shrink-0 self-center text-xs text-muted">{{ formatTimeAgo(new Date(item.updatedAt), 'en') }}</time>
            </RouterLink>
          </li>
        </ul>
        <UButton v-if="ready.length > 5 && !allPushed" color="neutral" variant="link" class="mt-1" @click="allPushed = true">
          Show all {{ ready.length }}
        </UButton>
      </section>
    </main>
  </div>
</template>
