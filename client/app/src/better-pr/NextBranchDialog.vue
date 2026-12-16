<script setup lang="ts">
import type { BranchPreview } from './api'
import { watchDebounced } from '@vueuse/core'
import { ref, watch } from 'vue'
import AppModal from '../components/AppModal.vue'
import LoadingState from '../components/LoadingState.vue'
import { api, messageOf } from './api'

const props = defineProps<{
  from: string
  /** Where to read what would be merged into the second branch. */
  previewPath: (to: string) => string
  /** Where to search branches. Without it, the second branch is already settled. */
  branchesPath?: (search: string) => string
  /** The second branch, or the one to start from when there is a choice. */
  initialTo?: string
  /** Ships exactly the previewed commits; the server refuses if either branch moved since. */
  confirm: (preview: BranchPreview, to: string) => Promise<void>
  /** The request itself is not on `from` yet, so the list below leaves it out. */
  beforeMerge?: string
}>()
const open = defineModel<boolean>('open', { required: true })

const to = ref<string>()
const preview = ref<BranchPreview>()
const error = ref('')
const busy = ref(false)

let asked = 0
async function load() {
  const turn = ++asked
  preview.value = undefined
  error.value = ''
  if (!to.value)
    return
  try {
    const result = await api<BranchPreview>(props.previewPath(to.value))
    // Another branch may have been picked while this one was loading.
    if (turn === asked)
      preview.value = result
  }
  catch (reason) {
    if (turn === asked)
      error.value = messageOf(reason)
  }
}

const branches = ref<string[]>([])
const search = ref('')
const searching = ref(false)
let searched = 0
async function findBranches() {
  if (!props.branchesPath)
    return
  const turn = ++searched
  searching.value = true
  try {
    const { items } = await api<{ items: string[] }>(props.branchesPath(search.value))
    if (turn === searched)
      branches.value = items.filter(name => name !== props.from)
  }
  catch (reason) {
    if (turn === searched)
      error.value = messageOf(reason)
  }
  finally {
    if (turn === searched)
      searching.value = false
  }
}
watchDebounced(search, findBranches, { debounce: 250 })

watch(open, (isOpen) => {
  if (!isOpen)
    return
  to.value = props.initialTo
  search.value = ''
  void load()
  void findBranches()
}, { immediate: true })

function pick(name: string) {
  to.value = name
  void load()
}

async function ship() {
  busy.value = true
  error.value = ''
  try {
    await props.confirm(preview.value!, to.value!)
    open.value = false
  }
  catch (reason) {
    const message = messageOf(reason)
    await load()
    error.value = message
  }
  finally {
    busy.value = false
  }
}

async function retry() {
  await Promise.all([load(), findBranches()])
}
</script>

<template>
  <AppModal v-model:open="open" :title="branchesPath ? `Merge to ${from}, then another branch` : `Continue to ${to}`" body-class="flex flex-col gap-4 text-sm">
    <UFormField v-if="branchesPath" label="Then merge into">
      <USelectMenu
        v-model:search-term="search"
        :model-value="to"
        :items="branches"
        :loading="searching"
        :disabled="busy"
        ignore-filter
        icon="i-ph-git-branch-duotone"
        placeholder="Choose a branch"
        :search-input="{ placeholder: 'Search branches' }"
        class="w-full"
        @update:model-value="pick($event)"
      >
        <template #empty>
          {{ searching ? 'Searching…' : 'No branch matches.' }}
        </template>
      </USelectMenu>
    </UFormField>
    <p v-if="error" class="text-error" role="alert">
      {{ error }}
    </p>
    <LoadingState v-if="to && !preview && !error" text="Checking what would be merged…" />
    <template v-if="preview">
      <p>
        <template v-if="beforeMerge">
          <strong>{{ beforeMerge }}</strong> merges into {{ from }} first. Once {{ from }} passes, everything on {{ from }} goes into {{ to }}.
        </template>
        <template v-else>
          Everything on {{ from }} goes into {{ to }}.
        </template>
      </p>
      <div v-if="preview.ridingCommits.length">
        <h3 class="mb-1 font-semibold">
          {{ beforeMerge ? `Already on ${from}, going too` : `Going into ${to}` }} <span class="font-normal text-muted tabular-nums">{{ preview.ridingCommits.length }}</span>
        </h3>
        <ul class="max-h-60 overflow-auto border border-default rounded-md">
          <li v-for="commit in preview.ridingCommits" :key="commit.sha" class="flex gap-2 border-b border-default px-3 py-1.5 last:border-b-0">
            <code class="text-muted">{{ commit.sha.slice(0, 7) }}</code><span class="min-w-0 break-words">{{ commit.title }}</span>
          </li>
        </ul>
      </div>
      <p v-else class="text-muted">
        {{ beforeMerge ? `Nothing else is waiting on ${from}.` : `${to} already has everything on ${from}.` }}
      </p>
    </template>
    <div class="flex justify-end gap-2">
      <UButton color="neutral" variant="outline" @click="open = false">
        Cancel
      </UButton>
      <UButton v-if="error && !preview" color="neutral" variant="outline" @click="retry()">
        Try again
      </UButton>
      <UButton v-else :loading="busy" :disabled="busy || !preview" @click="ship()">
        {{ to ? `Ship to ${to}` : 'Ship' }}
      </UButton>
    </div>
  </AppModal>
</template>
