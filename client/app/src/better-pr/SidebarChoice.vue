<script setup lang="ts">
import type { RequestItem } from './api'
import GithubAvatar from '../components/GithubAvatar.vue'

defineProps<{ choice: { name: string, count: number, title?: string, icon?: string, person?: RequestItem }, picked: boolean }>()
defineEmits<{ pick: [] }>()
</script>

<template>
  <UButton size="sm" color="neutral" :variant="picked ? 'soft' : 'ghost'" :aria-pressed="picked" :title="choice.title" class="w-full px-2" @click="$emit('pick')">
    <GithubAvatar v-if="choice.person" :login="choice.person.author!" :avatar-url="choice.person.avatarURL" :size="16" />
    <UIcon v-else :name="choice.icon!" class="size-4 shrink-0 text-muted" />
    <span class="min-w-0 flex-1 truncate text-left">{{ choice.name }}</span>
    <span class="tabular-nums text-muted">{{ choice.count }}</span>
  </UButton>
</template>
