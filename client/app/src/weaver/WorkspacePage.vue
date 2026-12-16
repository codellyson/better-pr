<script setup lang="ts">
import type { Provider } from './api'
import ActionButton from '@antfu/design/components/Action/ActionButton.vue'
import FormSearchField from '@antfu/design/components/Form/FormSearchField.vue'
import { computed, reactive, ref } from 'vue'
import { useDocumentTitle } from '../composables/useDocumentTitle'
import { api, messageOf, PROVIDER_NAME } from './api'
import AppNav from './AppNav.vue'
import { desktopServer, isDesktop } from './desktop'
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

const admin = computed(() => session.value?.member?.role === 'admin')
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
if (admin.value)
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

// Joining a second account to this one needs the browser's own session, so the website does it.
const connect = (provider: Provider) => act(provider, async () => {
  location.assign((await api<{ url: string }>('/auth/start', 'POST', { provider })).url)
})
const website = ref('')
if (isDesktop)
  void desktopServer().then(url => website.value = `${url}/#/workspace`)

const invite = ref('')
const createInvite = () => act('invite', async () => {
  invite.value = (await api<{ code: string }>('/api/invites', 'POST')).code
})
</script>

<template>
  <AppNav />
  <main class="mxa max-w-3xl w-full flex flex-col gap-8 px-4 py-5 text-sm">
    <p v-if="error" class="color-error-500" role="alert">
      {{ error }}
    </p>

    <section>
      <h2 class="mb-2 font-semibold">
        Repositories
      </h2>
      <ul v-if="watches.length" class="border border-base rounded-lg">
        <li v-for="watch in watches" :key="`${watch.provider}:${watch.path}`" class="flex items-center gap-3 border-b border-base px-4 py-2 last:border-b-0">
          <span class="min-w-0 flex-1 break-words">{{ watch.path }} <span class="color-muted">{{ PROVIDER_NAME[watch.provider] }}</span></span>
          <ActionButton v-if="admin" size="sm" :disabled="!!busy" @click="setWatch(watch, 'DELETE')">
            Remove
          </ActionButton>
        </li>
      </ul>
      <p v-else class="color-muted">
        {{ admin ? 'None yet. Add the ones your team reviews below.' : 'None yet. An admin can add them.' }}
      </p>

      <div v-if="admin" class="mt-4 flex flex-col gap-2">
        <FormSearchField v-model="query" placeholder="Find a repository to add" />
        <ul v-if="matches.length" class="max-h-80 overflow-auto border border-base rounded-lg">
          <li v-for="repo in matches.slice(0, LIMIT)" :key="`${repo.provider}:${repo.path}`" class="flex items-center gap-3 border-b border-base px-4 py-2 last:border-b-0">
            <span class="min-w-0 flex-1 break-words">{{ repo.path }} <span class="color-muted">{{ PROVIDER_NAME[repo.provider] }}</span></span>
            <ActionButton size="sm" :disabled="!!busy" @click="setWatch(repo, 'POST')">
              Add
            </ActionButton>
          </li>
        </ul>
        <p v-if="listing.size" class="color-muted" role="status">
          Loading your repositories…
        </p>
        <p v-else-if="matches.length > LIMIT" class="color-muted">
          {{ matches.length - LIMIT }} more. Search to narrow them down.
        </p>
        <p v-else-if="!matches.length && query" class="color-muted">
          No repository matches. If it belongs to a GitHub organization, an owner may need to approve Weaver first.
        </p>
      </div>
    </section>

    <section>
      <h2 class="mb-2 font-semibold">
        Your accounts
      </h2>
      <ul class="border border-base rounded-lg">
        <li v-for="provider in session?.providers" :key="provider" class="flex items-center gap-3 border-b border-base px-4 py-2 last:border-b-0">
          <span class="flex-1">{{ PROVIDER_NAME[provider] }} <span v-if="loginOf(provider)" class="color-muted">{{ loginOf(provider) }}</span></span>
          <a v-if="isDesktop" :href="website" class="btn-action-sm">{{ loginOf(provider) ? 'Reconnect' : 'Connect' }} on the website</a>
          <ActionButton v-else size="sm" :disabled="!!busy" @click="connect(provider)">
            {{ loginOf(provider) ? 'Reconnect' : 'Connect' }}
          </ActionButton>
        </li>
      </ul>
      <ActionButton class="mt-3" :disabled="!!busy" @click="act('signout', signOut)">
        Sign out
      </ActionButton>
    </section>

    <section v-if="admin">
      <h2 class="mb-2 font-semibold">
        Invite a teammate
      </h2>
      <p v-if="invite" class="mb-2">
        Send them this code. It works once, for 7 days.
        <code class="mt-1 block select-all break-all rounded bg-code p-2">{{ invite }}</code>
      </p>
      <ActionButton :disabled="!!busy" @click="createInvite()">
        Create invitation code
      </ActionButton>
    </section>
  </main>
</template>
