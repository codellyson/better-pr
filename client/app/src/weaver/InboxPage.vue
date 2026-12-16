<script setup lang="ts">
import type { RequestItem } from './api'
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import ActionIconButton from '@antfu/design/components/Action/ActionIconButton.vue'
import FeedbackEmptyState from '@antfu/design/components/Feedback/FeedbackEmptyState.vue'
import FeedbackLoading from '@antfu/design/components/Feedback/FeedbackLoading.vue'
import FormSearchField from '@antfu/design/components/Form/FormSearchField.vue'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import PrStatusIcon from '../components/diff/PrStatusIcon.vue'
import GithubAvatar from '../components/GithubAvatar.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { formatTimeAgo } from '../i18n/time-ago'
import { routeForRequest } from '../source-routes'
import { api, messageOf, PROVIDER_NAME, requestMark } from './api'
import AppNav from './AppNav.vue'
import { isActive, runs } from './runs'
import { session } from './session'

useDocumentTitle('Inbox')

const route = useRoute()
const query = ref(typeof route.query.repo === 'string' ? route.query.repo : '')
const items = ref<RequestItem[]>()
const problems = ref<string[]>([])
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const result = await api<{ items: RequestItem[], errors: string[] }>('/api/requests')
    items.value = result.items
    problems.value = result.errors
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
const unconnected = computed(() => {
  const connected = session.value?.identities?.map(identity => identity.provider) ?? []
  return [...new Set(watches.value.map(watch => watch.provider))].filter(provider => !connected.includes(provider))
})

const isMine = (item: RequestItem) => !!session.value?.identities?.some(identity => identity.provider === item.provider && identity.login === item.author)
const sections = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (items.value ?? [])
    .filter((item) => {
      const text = `${item.title} ${item.repo} ${item.author} ${requestMark(item.provider, item.number)}`.toLowerCase()
      return words.every(word => text.includes(word))
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return [
    { label: 'Yours', items: found.filter(isMine) },
    { label: 'Team', items: found.filter(item => !isMine(item)) },
  ].filter(section => section.items.length)
})

const isShipping = (item: RequestItem) => runs.value.some(run => isActive(run) && run.provider === item.provider && run.repo === item.repo && run.number === item.number)
</script>

<template>
  <AppNav />
  <main class="mxa max-w-5xl w-full flex flex-col gap-5 px-4 py-5">
    <div class="flex items-center gap-2">
      <FormSearchField v-model="query" placeholder="Search title, repository or author" class="flex-1" />
      <ActionIconButton icon="i-ph:arrows-clockwise-duotone" label="Refresh" tooltip="Refresh" :class="loading && 'animate-spin'" @click="load()" />
    </div>

    <p v-for="problem in problems" :key="problem" class="text-sm color-error-500" role="alert">
      {{ problem }}
    </p>
    <p v-for="provider in unconnected" :key="provider" class="text-sm color-muted">
      Some watched repositories are on {{ PROVIDER_NAME[provider] }}. <RouterLink to="/workspace" class="color-base underline underline-offset-2">
        Connect {{ PROVIDER_NAME[provider] }}
      </RouterLink> to see them.
    </p>

    <FeedbackLoading v-if="!items && loading" text="Loading open requests…" class="py-12" />
    <FeedbackEmptyState v-else-if="!watches.length" icon="i-ph:git-pull-request-duotone" title="No repositories yet" class="py-12">
      <template #hint>
        Pick the repositories your team reviews. Their open requests show up here.
      </template>
      <template #actions>
        <RouterLink to="/workspace" class="btn-primary">
          Add repositories
        </RouterLink>
      </template>
    </FeedbackEmptyState>
    <FeedbackEmptyState v-else-if="items && !sections.length" icon="i-ph:check-circle-duotone" :title="query ? 'Nothing matches that search' : 'Nothing open'" class="py-12">
      <template v-if="query" #actions>
        <ActionButton @click="query = ''">
          Clear search
        </ActionButton>
      </template>
    </FeedbackEmptyState>

    <section v-for="section in sections" :key="section.label">
      <h2 class="mb-2 text-sm font-semibold">
        {{ section.label }} <span class="font-normal color-muted tabular-nums">{{ section.items.length }}</span>
      </h2>
      <ul class="overflow-hidden border border-base rounded-lg">
        <li v-for="item in section.items" :key="`${item.provider}:${item.repo}:${item.number}`" class="border-b border-base last:border-b-0">
          <RouterLink :to="routeForRequest(item.provider, item.repo, item.number)" class="flex items-start gap-3 px-4 py-3 hover:bg-hover">
            <PrStatusIcon :state="item.draft ? 'draft' : 'open'" class="mt-0.5" />
            <span class="min-w-0 flex flex-1 flex-col gap-0.5">
              <span class="break-words font-medium leading-snug">{{ item.title }}</span>
              <span class="flex flex-wrap items-center gap-x-1.5 text-xs color-muted">
                <span>{{ item.repo }} {{ requestMark(item.provider, item.number) }}</span>
                <span aria-hidden="true">·</span>
                <span>into {{ item.target }}</span>
                <template v-if="item.author && section.label === 'Team'">
                  <span aria-hidden="true">·</span>
                  <span class="inline-flex items-center gap-1"><GithubAvatar :login="item.author" :avatar-url="item.avatarURL" :size="14" />{{ item.author }}</span>
                </template>
              </span>
            </span>
            <span class="shrink-0 pt-0.5 text-xs color-muted">
              <span v-if="isShipping(item)" class="color-active">Shipping</span>
              <time v-else :datetime="item.updatedAt">{{ formatTimeAgo(new Date(item.updatedAt), 'en') }}</time>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>
  </main>
</template>
