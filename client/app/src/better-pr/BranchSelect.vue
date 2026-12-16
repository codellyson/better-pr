<script setup lang="ts">
import type { Provider } from './api'
import { watchDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { api, messageOf, repoQuery } from './api'

const props = defineProps<{
  provider: Provider
  repo: string
  /** A branch that makes no sense here, such as the other side of the same merge. */
  exclude?: string
  disabled?: boolean
}>()
const branch = defineModel<string>()

const branches = ref<string[]>([])
const search = ref('')
const searching = ref(false)
const error = ref('')
let asked = 0
async function find() {
  const turn = ++asked
  searching.value = true
  error.value = ''
  try {
    const { items } = await api<{ items: string[] }>(`/api/branches?${repoQuery(props)}&search=${encodeURIComponent(search.value)}`)
    if (turn === asked)
      branches.value = items
  }
  catch (reason) {
    if (turn === asked)
      error.value = messageOf(reason)
  }
  finally {
    if (turn === asked)
      searching.value = false
  }
}
// The chosen branch may not be among those found, and the menu only shows what is in its list.
const choices = computed(() => {
  const names = branches.value.filter(name => name !== props.exclude)
  return branch.value && !search.value && !names.includes(branch.value) ? [branch.value, ...names] : names
})
watchDebounced(search, find, { debounce: 250 })
watch(() => [props.provider, props.repo], () => {
  branches.value = []
  void find()
}, { immediate: true })
</script>

<template>
  <div>
    <USelectMenu
      v-model="branch"
      v-model:search-term="search"
      :items="choices"
      :loading="searching"
      :disabled="disabled"
      ignore-filter
      icon="i-ph-git-branch-duotone"
      placeholder="Choose a branch"
      :search-input="{ placeholder: 'Search branches' }"
      class="w-full"
    >
      <template #empty>
        {{ searching ? 'Searching…' : 'No branch matches.' }}
      </template>
    </USelectMenu>
    <p v-if="error" class="mt-1 text-sm text-error" role="alert">
      {{ error }} <button type="button" class="underline underline-offset-2" @click="find()">
        Try again
      </button>
    </p>
  </div>
</template>
