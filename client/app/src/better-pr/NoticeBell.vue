<script setup lang="ts">
import { ref, watch } from 'vue'
import IconButton from '../components/IconButton.vue'
import { formatTimeAgo } from '../i18n/time-ago'
import { messageOf } from './api'
import { desktopOpensAtLogin, desktopSetOpensAtLogin, isDesktop } from './desktop'
import { allowedOnMac, markRead, notices, popups, popupsBlocked, setPopups, unread } from './notices'

const open = ref(false)
const blocked = ref(popupsBlocked())
const problem = ref<string>()
const switching = ref(false)
async function change(task: () => Promise<void>) {
  switching.value = true
  problem.value = undefined
  try {
    await task()
  }
  catch (error) {
    problem.value = `That did not work: ${messageOf(error)}`
  }
  blocked.value = popupsBlocked()
  switching.value = false
}
// macOS or the browser may have been told otherwise since.
watch(open, async () => {
  await allowedOnMac()
  blocked.value = popupsBlocked()
})
const atLogin = ref(false)
if (isDesktop)
  void desktopOpensAtLogin().then(on => atLogin.value = on, () => {})
async function setAtLogin(on: boolean) {
  await desktopSetOpensAtLogin(on)
  atLogin.value = on
}
function follow(id: string) {
  markRead(id)
  open.value = false
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end' }" :ui="{ content: 'w-96 max-w-[calc(100vw-1rem)]' }">
    <UChip :show="unread > 0" :text="unread" size="2xl" inset>
      <IconButton icon="i-ph-bell-duotone" :label="unread ? `Notifications, ${unread} unread` : 'Notifications'" />
    </UChip>
    <template #content>
      <div class="flex items-center justify-between border-b border-default py-1.5 pl-4 pr-2">
        <h2 class="text-sm font-semibold">
          Notifications
        </h2>
        <UButton color="neutral" variant="ghost" size="xs" :disabled="!unread" @click="markRead()">
          Mark all read
        </UButton>
      </div>
      <ul v-if="notices.length" class="max-h-96 overflow-y-auto">
        <li v-for="notice in notices" :key="notice.id" class="border-b border-default last:border-b-0">
          <RouterLink :to="notice.path" class="flex items-start gap-2.5 px-4 py-2.5 hover:bg-elevated/60" @click="follow(notice.id)">
            <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="!notice.read && 'bg-primary'">
              <span v-if="!notice.read" class="sr-only">Unread</span>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block break-words text-sm font-medium leading-snug">{{ notice.title }}</span>
              <span class="line-clamp-2 break-words text-xs text-muted">{{ notice.body }}</span>
            </span>
            <time class="shrink-0 pt-0.5 text-xs text-muted" :datetime="new Date(notice.at).toISOString()">{{ formatTimeAgo(new Date(notice.at), 'en') }}</time>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="px-4 py-6 text-center text-sm text-muted">
        Nothing yet. New requests, comments, approvals and merges show up here.
      </p>
      <div class="flex flex-col gap-3 border-t border-default px-4 py-3">
        <USwitch :model-value="popups && !blocked" :disabled="!!blocked" :loading="switching" :label="isDesktop ? 'Show on this Mac' : 'Show on this computer'"
          :description="blocked ?? (isDesktop ? undefined : 'Also when better-pr is closed, while your browser is running.')" @update:model-value="(on: boolean) => change(() => setPopups(on))" />
        <USwitch v-if="isDesktop" :model-value="atLogin" :loading="switching" label="Open at login" description="Starts in the background, so nothing is missed." @update:model-value="(on: boolean) => change(() => setAtLogin(on))" />
        <p v-if="problem" class="text-xs text-error" role="alert">
          {{ problem }}
        </p>
      </div>
    </template>
  </UPopover>
</template>
