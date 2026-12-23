<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import { messageOf } from './api'
import { desktopNewerVersion, desktopUpdate } from './desktop'
import { poll } from './poll'

const version = ref<string | null>(null)
const updating = ref(false)
const error = ref('')

// Someone who opens it at login may not restart it for weeks. Offline is no reason to say anything.
const { stop } = poll(async () => {
  version.value = await desktopNewerVersion().catch(() => null)
}, () => version.value ? undefined : 6 * 3_600_000, { whenHidden: true })
onScopeDispose(stop)

function later() {
  stop()
  version.value = null
}

async function update() {
  updating.value = true
  error.value = ''
  await desktopUpdate().catch(reason => error.value = messageOf(reason))
  updating.value = false
}
</script>

<template>
  <div v-if="version" class="border-b border-default bg-elevated py-2 text-sm">
    <div class="page flex items-center gap-3">
      <p class="flex-1" :role="error ? 'alert' : 'status'">
        {{ error ? `The update did not install: ${error}` : `better-pr ${version} is ready to install.` }}
      </p>
      <UButton color="neutral" variant="ghost" size="sm" :disabled="updating" @click="later()">
        Later
      </UButton>
      <UButton size="sm" :loading="updating" @click="update()">
        {{ updating ? 'Updating…' : error ? 'Try again' : 'Update and restart' }}
      </UButton>
    </div>
  </div>
</template>
