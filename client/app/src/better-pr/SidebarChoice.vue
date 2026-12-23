<script setup lang="ts">
import type { RequestItem } from './api'
import type { Watch } from './session'
import GithubAvatar from '../components/GithubAvatar.vue'
import IconButton from '../components/IconButton.vue'

defineProps<{ choice: { name: string, count: number, title?: string, icon?: string, person?: RequestItem, watch?: Watch }, picked: boolean }>()
defineEmits<{ pick: [], pin: [] }>()
</script>

<template>
  <div class="group/choice relative">
    <UButton color="neutral" :variant="picked ? 'soft' : 'ghost'" :aria-pressed="picked" :title="choice.title" class="w-full" @click="$emit('pick')">
      <GithubAvatar v-if="choice.person" :login="choice.person.author!" :avatar-url="choice.person.avatarURL" :size="16" />
      <UIcon v-else :name="choice.icon!" class="size-4 shrink-0 text-muted" />
      <span class="min-w-0 flex-1 truncate text-left">{{ choice.name }}</span>
      <span class="tabular-nums text-muted" :class="{ 'group-hover/choice:invisible group-focus-within/choice:invisible pointer-coarse:mr-6 pointer-coarse:visible!': choice.watch }">{{ choice.count }}</span>
    </UButton>
    <IconButton
      v-if="choice.watch" compact :icon="choice.watch.pinned ? 'i-ph-push-pin-slash-duotone' : 'i-ph-push-pin-duotone'" :label="`${choice.watch.pinned ? 'Unpin' : 'Pin'} ${choice.name}`"
      class="absolute inset-y-0 right-1 my-auto h-6 opacity-0 focus-visible:opacity-100 group-hover/choice:opacity-100 group-focus-within/choice:opacity-100 pointer-coarse:opacity-100" @click="$emit('pin')"
    />
  </div>
</template>
