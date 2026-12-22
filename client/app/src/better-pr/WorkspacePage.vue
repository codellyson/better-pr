<script setup lang="ts">
import type { Provider } from './api'
import { computed, reactive, ref } from 'vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { api, messageOf, PROVIDER_NAME } from './api'
import AppNav from './AppNav.vue'
import { connect, connecting } from './connect'
import { loadSession, session, signOut } from './session'

useDocumentTitle('Workspace')

interface Repository { provider: Provider, path: string }

const error = ref('')
const busy = ref('')
async function act(key: string, task: () => Promise<unknown>) {
  busy.value = key
  error.value = ''
  try {
    await task()
  }
  catch (reason) {
    error.value = messageOf(reason)
  }
  finally {
    busy.value = ''
  }
}

const watches = computed(() => session.value?.watches ?? [])
const loginOf = (provider: Provider) => session.value?.identities?.find(identity => identity.provider === provider)?.login

const repositories = ref<Repository[]>([])
const listing = reactive(new Set<Provider>())
async function listRepositories(provider: Provider) {
  listing.add(provider)
  try {
    for (let page = 1; page <= 100; page++) {
      const result = await api<{ items: Repository[], hasMore: boolean }>(`/api/repositories?provider=${provider}&page=${page}`)
      repositories.value = [...repositories.value, ...result.items]
      if (!result.hasMore)
        break
    }
  }
  catch (reason) {
    error.value = messageOf(reason)
  }
  listing.delete(provider)
}
session.value!.identities!.forEach(identity => void listRepositories(identity.provider))

const query = ref('')
const LIMIT = 30
const matches = computed(() => {
  const watched = new Set(watches.value.map(watch => `${watch.provider}:${watch.path}`))
  return repositories.value.filter(repo => !watched.has(`${repo.provider}:${repo.path}`) && repo.path.toLowerCase().includes(query.value.trim().toLowerCase()))
})

const setWatch = (repo: Repository, method: 'POST' | 'DELETE') => act(`${repo.provider}:${repo.path}`, async () => {
  await api('/api/watches', method, { provider: repo.provider, repo: repo.path })
  await loadSession()
})

</script>

<template>
  <AppNav />
  <main class="page flex flex-col gap-8 py-6 text-sm *:max-w-3xl">
    <h1 class="-mb-2 flex min-h-8 items-center text-lg font-semibold">
      Workspace
    </h1>
    <p v-if="error" class="text-error" role="alert">
      {{ error }}
    </p>

    <section>
      <h2 class="mb-2 font-semibold">
        Repositories
      </h2>
      <ul v-if="watches.length" class="border border-default rounded-lg">
        <li v-for="watch in watches" :key="`${watch.provider}:${watch.path}`" class="flex items-center gap-3 border-b border-default px-4 py-2 last:border-b-0">
          <span class="min-w-0 flex-1 break-words">{{ watch.path }} <span class="text-muted">{{ PROVIDER_NAME[watch.provider] }}</span></span>
          <UButton color="neutral" variant="outline" size="sm" :disabled="!!busy" @click="setWatch(watch, 'DELETE')">
            Remove
          </UButton>
        </li>
      </ul>
      <p v-else class="text-muted">
        None yet. Add the ones you review below.
      </p>

      <div class="mt-4 flex flex-col gap-2">
        <UInput v-model="query" type="search" icon="i-ph-magnifying-glass" placeholder="Find a repository to add" />
        <ul v-if="matches.length" class="max-h-80 overflow-auto border border-default rounded-lg">
          <li v-for="repo in matches.slice(0, LIMIT)" :key="`${repo.provider}:${repo.path}`" class="flex items-center gap-3 border-b border-default px-4 py-2 last:border-b-0">
            <span class="min-w-0 flex-1 break-words">{{ repo.path }} <span class="text-muted">{{ PROVIDER_NAME[repo.provider] }}</span></span>
            <UButton color="neutral" variant="outline" size="sm" :disabled="!!busy" @click="setWatch(repo, 'POST')">
              Add
            </UButton>
          </li>
        </ul>
        <p v-if="listing.size" class="text-muted" role="status">
          Loading your repositories…
        </p>
        <p v-else-if="matches.length > LIMIT" class="text-muted">
          {{ matches.length - LIMIT }} more. Search to narrow them down.
        </p>
        <p v-else-if="!matches.length && query" class="text-muted">
          No repository matches. If it belongs to a GitHub organization, an owner may need to approve better-pr first.
        </p>
      </div>
    </section>

    <section>
      <h2 class="mb-2 font-semibold">
        Your accounts
      </h2>
      <ul class="border border-default rounded-lg">
        <li v-for="provider in session?.providers" :key="provider" class="flex items-center gap-3 border-b border-default px-4 py-2 last:border-b-0">
          <span class="flex-1">{{ PROVIDER_NAME[provider] }} <span v-if="loginOf(provider)" class="text-muted">{{ loginOf(provider) }}</span></span>
          <UButton color="neutral" variant="outline" size="sm" :loading="connecting === provider" :disabled="!!busy || !!connecting" @click="connect(provider)">
            {{ loginOf(provider) ? 'Reconnect' : 'Connect' }}
          </UButton>
        </li>
      </ul>
      <UButton color="neutral" variant="outline" class="mt-3" :disabled="!!busy" @click="act('signout', signOut)">
        Sign out
      </UButton>
    </section>
  </main>
</template>
