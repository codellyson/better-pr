<script setup lang="ts">
import { ref } from 'vue'
import IconButton from '../components/IconButton.vue'
import { formatTimeAgo } from '../i18n/time-ago'
import { isDesktop } from './desktop'
import { notices, popups, popupsBlocked, setPopups, unread } from './notices'

const open = ref(false)
const blocked = ref(popupsBlocked())
async function toggle(on: boolean) {
  await setPopups(on)
  blocked.value = popupsBlocked()
}
function markAll() {
  notices.value = notices.value.map(notice => ({ ...notice, read: true }))
}
function follow(id: string) {
  notices.value = notices.value.map(notice => notice.id === id ? { ...notice, read: true } : notice)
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
        <UButton color="neutral" variant="ghost" size="xs" :disabled="!unread" @click="markAll()">
          Mark all read
        </UButton>
      </div>
      <ul v-if="notices.length" class="max-h-96 overflow-y-auto">
        <li v-for="notice in notices" :key="notice.id" class="border-b border-default last:border-b-0">
          <RouterLink :to="notice.to" class="flex items-start gap-2.5 px-4 py-2.5 hover:bg-elevated/60" @click="follow(notice.id)">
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
      <div class="border-t border-default px-4 py-3">
        <USwitch :model-value="popups && !blocked" :disabled="blocked" :label="isDesktop ? 'Show on this Mac' : 'Show on this computer'"
          :description="blocked ? 'Your browser blocks these. Allow notifications for this site in its settings.' : isDesktop ? undefined : 'Works while a better-pr tab is open.'" @update:model-value="toggle" />
      </div>
    </template>
  </UPopover>
</template>
