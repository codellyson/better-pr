<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  login: string
  avatarUrl?: string
  size?: number
}>(), { size: 20 })

const failed = ref(false)
// No github.com fallback: a GitLab login is often a different person's GitHub account.
const src = computed(() => props.avatarUrl)

watch(src, () => {
  failed.value = false
})
</script>

<template>
  <span
    role="img"
    :aria-label="$t('common.avatar', { login })"
    :style="{ width: `${size}px`, height: `${size}px` }"
    class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-elevated/50"
  >
    <img v-if="src && !failed" :src="src" alt="" class="h-full w-full object-cover" @error="failed = true">
    <span v-else aria-hidden="true" class="text-xs font-medium leading-none opacity-65">{{ login.charAt(0).toUpperCase() || '?' }}</span>
  </span>
</template>
